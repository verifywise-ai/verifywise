import { ProjectModel } from "../domain.layer/models/project/project.model";
import { ValidationException } from "../domain.layer/exceptions/custom.exception";
import { sequelize } from "../database/db";
import { ProjectsMembersModel } from "../domain.layer/models/projectsMembers/projectsMembers.model";
import { QueryTypes, Transaction } from "sequelize";
import { LifecycleStage } from "../domain.layer/enums/lifecycle-stage.enum";
import { parseDepartment } from "./lifecycle.utils";
import { projectVisibilitySql } from "./projectVisibility.utils";
import { taskAssigneeOfProjectSql } from "./taskEntityLink.utils";
import { VendorsProjectsModel } from "../domain.layer/models/vendorsProjects/vendorsProjects.model";
import { RiskModel } from "../domain.layer/models/risks/risk.model";
import { FileModel } from "../domain.layer/models/file/file.model";
import { ProjectFrameworksModel } from "../domain.layer/models/projectFrameworks/projectFrameworks.model";
import { frameworkDeletionMap } from "../types/framework.type";
import {
  deleteProjectImportedFrameworksQuery,
  getImportedFrameworksForProjectsQuery,
} from "../extensions/framework-import/importedAssessment.service";
import { IProjectAttributes } from "../domain.layer/interfaces/i.project";
import { IRoleAttributes } from "../domain.layer/interfaces/i.role";
import { runEventAutomations } from "./automation/automationActions.utils";
import {
  buildProjectReplacements,
  buildProjectUpdateReplacements,
} from "./automation/project.automation.utils";
import {
  deleteAllCustomFieldValuesForEntityQuery,
  fetchCustomFieldsForEntities,
} from "./customField.utils";
import { findUsersNotInOrganization } from "./user.utils";
import {
  formatExternalOwnerName,
  OwnerRuleOptions,
  resolveOwnerForCreate,
  resolveOwnerForUpdate,
} from "./externalOwner.utils";
import {
  highRiskRolesArraySql,
  normalizeHighRiskRoles,
  withLegacyHighRiskRole,
} from "./highRiskRoles.utils";
import { effectiveRiskLevelSql } from "./riskLevel.utils";
import { EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID } from "../structures";

/**
 * The owner's name as plain text (automation emails, reports): the user's full
 * name, "Name (external)" for an external owner, or the fallback for neither.
 */
export const resolveProjectOwnerName = async (
  row: { owner?: number | null; external_owner_name?: string | null },
  fallback: string,
  transaction?: Transaction,
): Promise<string> => {
  if (row.owner) {
    const owner = (await sequelize.query(
      `SELECT TRIM(COALESCE(name, '') || ' ' || COALESCE(surname, '')) AS full_name
         FROM users WHERE id = :owner_id;`,
      { replacements: { owner_id: row.owner }, transaction },
    )) as [{ full_name: string }[], number];
    if (owner[0]?.[0]?.full_name) return owner[0][0].full_name;
  }
  return row.external_owner_name ? formatExternalOwnerName(row.external_owner_name) : fallback;
};

/**
 * Turn a client member list into the ids to store. Clients send "7" for 7, and
 * a repeated id would fail on the unique key, so normalise and de-duplicate.
 * Reject ids that are not users of this organization: otherwise any user id
 * could be added, and the "added to use case" email went to other tenants.
 */
const normaliseMemberIds = async (
  members: unknown[],
  organizationId: number,
  transaction: Transaction,
): Promise<number[]> => {
  const numericIds = members.map(Number);
  if (numericIds.some((m) => !Number.isInteger(m) || m <= 0)) {
    throw new ValidationException("All member IDs must be positive integers", "members", members);
  }
  const memberIds = [...new Set(numericIds)];
  const outside = await findUsersNotInOrganization(memberIds, organizationId, transaction);
  if (outside.length > 0) {
    throw new ValidationException("Members must be users of this organization", "members", outside);
  }
  return memberIds;
};

/**
 * Reject an owner who is not a user of this organization, for the same reason
 * as members: the owner is notified by id. null (no owner) is allowed.
 */
const assertOwnerInOrganization = async (
  owner: unknown,
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  if (owner === undefined || owner === null) return;
  const ownerId = Number(owner);
  if (
    !Number.isInteger(ownerId) ||
    ownerId <= 0 ||
    (await findUsersNotInOrganization([ownerId], organizationId, transaction)).length > 0
  ) {
    throw new ValidationException("Owner must be a user of this organization", "owner", owner);
  }
};

// Function to generate the next sequential UC ID
// Using a database sequence to fetch the next value
export const generateNextUcId = async (
  _organizationId: number,
  transaction: Transaction,
): Promise<string> => {
  const result = await sequelize.query<{ next_id: number }>(
    `SELECT nextval('project_uc_id_seq') AS next_id`,
    {
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  const nextNumber = result[0].next_id;
  return `UC-${nextNumber}`;
};

interface GetUserProjectsOptions {
  userId: number;
  role: IRoleAttributes["name"];
  transaction?: Transaction;
}

export const getUserProjects = async (
  { userId, role, transaction }: GetUserProjectsOptions,
  organizationId: number,
) => {
  const visibility = projectVisibilitySql("p", { userId, role });
  const replacements: { [key: string]: any } = { organizationId, ...visibility.replacements };

  const finalQuery = [
    `SELECT DISTINCT p.*`,
    `FROM projects p`,
    `WHERE p.organization_id = :organizationId${visibility.sql}`,
    "ORDER BY p.created_at DESC, p.id ASC",
  ].join("\n");

  const projects = await sequelize.query(finalQuery, {
    replacements,
    model: ProjectModel,
    mapToModel: true,
    type: QueryTypes.SELECT,
    transaction,
  });
  projects.forEach((project) => withLegacyHighRiskRole(project));
  return projects;
};

/**
 * Add a user to a use case's team if they are not on it. Idempotent, inside the
 * caller's transaction. Used so naming an external owner never locks out the
 * non-Admin who did it: their access otherwise came only from being the owner.
 */
export const ensureProjectMemberQuery = async (
  projectId: number,
  userId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `INSERT INTO projects_members (organization_id, project_id, user_id)
     VALUES (:organizationId, :projectId, :userId)
     ON CONFLICT (user_id, project_id) DO NOTHING;`,
    { replacements: { organizationId, projectId, userId }, transaction },
  );
};

/**
 * Keep the user who owned a use case on its team once it moves to an external
 * owner, unless they are an Admin of this organization, who sees it by role.
 */
export const keepPreviousOwnerAsMemberQuery = async (
  projectId: number,
  previousOwnerId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query(
    `INSERT INTO projects_members (organization_id, project_id, user_id)
     SELECT om.organization_id, :projectId, om.user_id
       FROM organization_members om
      WHERE om.organization_id = :organizationId
        AND om.user_id = :previousOwnerId
        AND om.role_id <> 1
     ON CONFLICT (user_id, project_id) DO NOTHING;`,
    { replacements: { organizationId, projectId, previousOwnerId }, transaction },
  );
};

export type ProjectAccess = "allowed" | "denied" | "not_found";

type ProjectViewer = { userId: number; role: string };
type ProjectAccessSql = ReturnType<typeof projectVisibilitySql>;

/**
 * Whether the user can see this use case, by the rule that scopes the use case
 * list. Tells a use case they may not see from one that is not in their
 * organization, so a caller can keep answering 404 for the second.
 */
export const getProjectAccessQuery = async (
  projectId: number,
  viewer: ProjectViewer,
  organizationId: number,
  transaction?: Transaction,
): Promise<ProjectAccess> =>
  evaluateProjectAccess(projectVisibilitySql("p", viewer), projectId, organizationId, transaction);

/**
 * SQL condition: :visibilityUserId approves a step of the active workflow set
 * on `p`. Setting that workflow takes write access to the use case and editing
 * one takes approvalWorkflow.admin, so nobody can grant themselves this. The
 * caller's query must bind :organizationId and :visibilityUserId.
 */
const WORKFLOW_APPROVER_OF_PROJECT_SQL = `EXISTS (
    SELECT 1
      FROM approval_workflows aw
      JOIN approval_workflow_steps aws
        ON aws.workflow_id = aw.id AND aws.organization_id = :organizationId
      JOIN approval_step_approvers asa
        ON asa.workflow_step_id = aws.id AND asa.organization_id = :organizationId
     WHERE aw.organization_id = :organizationId
       AND aw.id = p.approval_workflow_id
       AND aw.is_active = true
       AND asa.approver_id = :visibilityUserId)`;

/**
 * Same as getProjectAccessQuery, and also true for the assignees of a task
 * linked to the use case and the approvers of its workflow. Reads only: both
 * are sent to the use case to do their part, not to change it, and it is not
 * added to their list.
 */
export const getProjectReadAccessQuery = async (
  projectId: number,
  viewer: ProjectViewer,
  organizationId: number,
  transaction?: Transaction,
): Promise<ProjectAccess> => {
  const visibility = projectVisibilitySql("p", viewer);
  const readAccess: ProjectAccessSql = visibility.sql
    ? {
        sql: ` AND ((TRUE${visibility.sql}) OR ${taskAssigneeOfProjectSql("p.id")} OR ${WORKFLOW_APPROVER_OF_PROJECT_SQL})`,
        replacements: visibility.replacements,
      }
    : visibility;
  return evaluateProjectAccess(readAccess, projectId, organizationId, transaction);
};

const evaluateProjectAccess = async (
  visibility: ProjectAccessSql,
  projectId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<ProjectAccess> => {
  const rows = await sequelize.query<{ can_view: boolean | null }>(
    `SELECT (TRUE${visibility.sql}) AS can_view FROM projects p
      WHERE p.organization_id = :organizationId AND p.id = :projectId`,
    {
      replacements: { organizationId, projectId, ...visibility.replacements },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  if (rows.length === 0) return "not_found";
  // A NULL owner makes the comparison NULL, which is no access.
  return rows[0].can_view === true ? "allowed" : "denied";
};

/**
 * Which of these use cases of the organization the user cannot change: the
 * write rule of getProjectAccessQuery (projectVisibilitySql) for many ids in
 * one query. Ids not in the organization are not listed (nothing to refuse).
 */
export const inaccessibleUseCasesQuery = async (
  projectIds: number[],
  viewer: ProjectViewer,
  organizationId: number,
): Promise<number[]> => {
  if (projectIds.length === 0) return [];
  const visibility = projectVisibilitySql("p", viewer);
  if (!visibility.sql) return [];
  const rows = await sequelize.query<{ id: number }>(
    `SELECT p.id FROM projects p
      WHERE p.organization_id = :organizationId AND p.id IN (:projectIds)
        AND (TRUE${visibility.sql}) IS NOT TRUE`,
    {
      replacements: { organizationId, projectIds, ...visibility.replacements },
      type: QueryTypes.SELECT,
    },
  );
  return rows.map((r) => r.id);
};

/** Whether the user can see this use case, inside the caller's transaction. */
export const canViewProjectQuery = async (
  projectId: number,
  viewer: ProjectViewer,
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> =>
  (await getProjectAccessQuery(projectId, viewer, organizationId, transaction)) === "allowed";

export const getAllProjectsQuery = async (
  {
    userId,
    role,
  }: {
    userId: number;
    role: IRoleAttributes["name"];
  },
  organizationId: number,
): Promise<IProjectAttributes[]> => {
  if (!userId || !role) {
    throw new Error("User ID and role are required to fetch projects.");
  }

  const projects = await getUserProjects({ userId, role }, organizationId);

  if (!projects || projects.length === 0) return [];

  const projectIds = projects.map((p) => p.id).filter((id): id is number => typeof id === "number");
  const customFieldsByProject = await fetchCustomFieldsForEntities(
    "project",
    projectIds,
    organizationId,
  );
  const importedByProject = await getImportedFrameworksForProjectsQuery(projectIds, organizationId);

  // Batched reads: one frameworks query and one members query for all projects
  const frameworkRows = (
    projectIds.length > 0
      ? ((await sequelize.query(
          `
        SELECT
          pf.project_id AS project_id,
          pf.id AS project_framework_id, pf.framework_id,
          f.name AS name
        FROM projects_frameworks pf
        JOIN frameworks f ON pf.framework_id = f.id
        WHERE pf.organization_id = :organizationId AND pf.project_id IN (:projectIds)`,
          {
            replacements: { organizationId, projectIds },
            type: QueryTypes.SELECT,
          },
        )) as {
          project_id: number;
          project_framework_id: number;
          framework_id: number;
          name: string;
        }[])
      : []
  ) as {
    project_id: number;
    project_framework_id: number;
    framework_id: number;
    name: string;
  }[];
  const frameworksByProject = new Map<
    number,
    { project_framework_id: number; framework_id: number; name: string }[]
  >();
  for (const row of frameworkRows) {
    const bucket = frameworksByProject.get(row.project_id);
    const entry = {
      project_framework_id: row.project_framework_id,
      framework_id: row.framework_id,
      name: row.name,
    };
    if (bucket) {
      bucket.push(entry);
    } else {
      frameworksByProject.set(row.project_id, [entry]);
    }
  }

  const memberRows = (
    projectIds.length > 0
      ? await sequelize.query(
          `SELECT project_id, user_id FROM projects_members WHERE organization_id = :organizationId AND project_id IN (:projectIds)`,
          {
            replacements: { organizationId, projectIds },
            type: QueryTypes.SELECT,
          },
        )
      : []
  ) as { project_id: number; user_id: number }[];
  const membersByProject = new Map<number, number[]>();
  for (const row of memberRows) {
    const bucket = membersByProject.get(row.project_id);
    if (bucket) {
      bucket.push(row.user_id);
    } else {
      membersByProject.set(row.project_id, [row.user_id]);
    }
  }

  for (let project of projects) {
    (project.dataValues as any)["framework"] = frameworksByProject.get(project.id!) ?? [];
    (project.dataValues as any)["imported_frameworks"] = importedByProject.get(project.id!) ?? [];
    (project.dataValues as any)["members"] = membersByProject.get(project.id!) ?? [];
    (project.dataValues as any)["custom_fields"] = customFieldsByProject.get(project.id!) ?? [];
  }

  return projects;
};

export const getProjectByIdQuery = async (
  id: number,
  organizationId: number,
): Promise<IProjectAttributes | null> => {
  const result = await sequelize.query(
    `SELECT * FROM projects WHERE organization_id = :organizationId AND id = :id`,
    {
      replacements: { organizationId, id },
      mapToModel: true,
      model: ProjectModel,
    },
  );
  if (result.length === 0) return null;
  const project = withLegacyHighRiskRole(result[0]);
  const projectFramework = (await sequelize.query(
    `
      SELECT
        pf.id AS project_framework_id, pf.framework_id,
        f.name AS name
      FROM projects_frameworks pf
      JOIN frameworks f ON pf.framework_id = f.id
      WHERE pf.organization_id = :organizationId AND pf.project_id = :project_id`,
    {
      replacements: { organizationId, project_id: project.id },
    },
  )) as [{ project_framework_id: number; framework_id: number; name: string }[], number];
  (project.dataValues as any)["framework"] = [];
  for (let pf of projectFramework[0]) {
    (project.dataValues as any)["framework"].push(pf);
  }
  // Imported frameworks live outside projects_frameworks (#5254).
  const importedByProject = await getImportedFrameworksForProjectsQuery(
    [project.id!],
    organizationId,
  );
  (project.dataValues as any)["imported_frameworks"] = importedByProject.get(project.id!) ?? [];

  (project.dataValues as any)["owner_name"] = await resolveProjectOwnerName(project, "Unassigned");

  const members = await sequelize.query(
    `SELECT user_id FROM projects_members WHERE organization_id = :organizationId AND project_id = :project_id`,
    {
      replacements: { organizationId, project_id: project.id },
      mapToModel: true,
      model: ProjectsMembersModel,
    },
  );
  (project.dataValues as any)["members"] = members.map((m) => m.user_id);

  return project;
};

export const countSubControlsByProjectId = async (
  project_id: number,
  organizationId: number,
): Promise<{
  totalSubcontrols: string;
  doneSubcontrols: string;
}> => {
  const result = await sequelize.query(
    `SELECT COUNT(*) AS "totalSubcontrols", COUNT(CASE WHEN sc.status = 'Done' THEN 1 END) AS "doneSubcontrols" FROM
      controlcategories cc JOIN controls c ON cc.id = c.control_category_id AND c.organization_id = :organizationId
        JOIN subcontrols sc ON c.id = sc.control_id AND sc.organization_id = :organizationId
      WHERE cc.organization_id = :organizationId AND cc.project_id = :project_id`,
    {
      replacements: { organizationId, project_id },
      type: QueryTypes.SELECT,
    },
  );
  return result[0] as {
    totalSubcontrols: string;
    doneSubcontrols: string;
  };
};

export const countAnswersByProjectId = async (
  project_id: number,
  organizationId: number,
): Promise<{
  totalAssessments: string;
  answeredAssessments: string;
}> => {
  const result = await sequelize.query(
    `SELECT COUNT(*) AS "totalAssessments", COUNT(CASE WHEN q.status = 'Done' THEN 1 END) AS "answeredAssessments" FROM
      assessments a JOIN topics t ON a.id = t.assessment_id AND t.organization_id = :organizationId
        JOIN subtopics st ON t.id = st.topic_id AND st.organization_id = :organizationId
          JOIN questions q ON st.id = q.subtopic_id AND q.organization_id = :organizationId
      WHERE a.organization_id = :organizationId AND a.project_id = :project_id`,
    {
      replacements: { organizationId, project_id },
      type: QueryTypes.SELECT,
    },
  );
  return result[0] as {
    totalAssessments: string;
    answeredAssessments: string;
  };
};

/**
 * Batched countSubControlsByProjectId for many projects: one GROUP BY query
 * instead of one per project.
 */
export const countSubControlsByProjectIdsQuery = async (
  projectIds: number[],
  organizationId: number,
): Promise<Map<number, { totalSubcontrols: number; doneSubcontrols: number }>> => {
  const counts = new Map<number, { totalSubcontrols: number; doneSubcontrols: number }>();
  if (projectIds.length === 0) return counts;
  const rows = await sequelize.query<{ project_id: number; total: number; done: number }>(
    `SELECT cc.project_id, COUNT(sc.id)::int AS total, COUNT(CASE WHEN sc.status = 'Done' THEN 1 END)::int AS done FROM
      controlcategories cc JOIN controls c ON cc.id = c.control_category_id AND c.organization_id = :organizationId
        JOIN subcontrols sc ON c.id = sc.control_id AND sc.organization_id = :organizationId
      WHERE cc.organization_id = :organizationId AND cc.project_id IN (:projectIds)
      GROUP BY cc.project_id`,
    {
      replacements: { organizationId, projectIds },
      type: QueryTypes.SELECT,
    },
  );
  for (const row of rows) {
    counts.set(Number(row.project_id), {
      totalSubcontrols: row.total,
      doneSubcontrols: row.done,
    });
  }
  return counts;
};

/**
 * Batched countAnswersByProjectId for many projects: one GROUP BY query
 * instead of one per project.
 */
export const countAnswersByProjectIdsQuery = async (
  projectIds: number[],
  organizationId: number,
): Promise<Map<number, { totalAssessments: number; answeredAssessments: number }>> => {
  const counts = new Map<number, { totalAssessments: number; answeredAssessments: number }>();
  if (projectIds.length === 0) return counts;
  const rows = await sequelize.query<{ project_id: number; total: number; done: number }>(
    `SELECT a.project_id, COUNT(q.id)::int AS total, COUNT(CASE WHEN q.status = 'Done' THEN 1 END)::int AS done FROM
      assessments a JOIN topics t ON a.id = t.assessment_id AND t.organization_id = :organizationId
        JOIN subtopics st ON t.id = st.topic_id AND st.organization_id = :organizationId
          JOIN questions q ON st.id = q.subtopic_id AND q.organization_id = :organizationId
      WHERE a.organization_id = :organizationId AND a.project_id IN (:projectIds)
      GROUP BY a.project_id`,
    {
      replacements: { organizationId, projectIds },
      type: QueryTypes.SELECT,
    },
  );
  for (const row of rows) {
    counts.set(Number(row.project_id), {
      totalAssessments: row.total,
      answeredAssessments: row.done,
    });
  }
  return counts;
};

/**
 * Server-decided fields of a new use case (#5187). Never read from the
 * project object, which the legacy create endpoint fills from the request
 * body: every new use case starts planned, and opening an approval request
 * (services/projects/approvalRequest.service.ts) is what moves it to review.
 */
export interface NewProjectServerFields {
  /** Run through parseDepartment; an invalid value is a 400. */
  department?: unknown;
  /** Reject a use case with no owner of either kind. On for the v1 API only. */
  requireOwner?: boolean;
}

export const createNewProjectQuery = async (
  project: Partial<ProjectModel> & { enable_ai_data_insertion?: boolean },
  members: number[],
  frameworks: number[] | undefined,
  organizationId: number,
  /** Null when the system creates the project (EU AI Act (organization) auto-add). */
  userId: number | null,
  transaction: Transaction,
  isDemo: boolean = false,
  serverFields: NewProjectServerFields = {},
): Promise<ProjectModel> => {
  const department = parseDepartment(serverFields.department);
  if (!department.ok) {
    throw new ValidationException("Invalid department", "department", serverFields.department, {
      i18nKey: "Invalid department",
    });
  }
  const ownership = resolveOwnerForCreate(project, {
    requireOwner: serverFields.requireOwner ?? false,
  });
  await assertOwnerInOrganization(ownership.owner, organizationId, transaction);
  const memberIds = await normaliseMemberIds(members, organizationId, transaction);
  // Frameworks are optional for use cases; default to empty array
  const projectFrameworks = frameworks || [];
  const allowedFrameworks: number[] = [];
  if (project.is_organizational === true) {
    const result = (await sequelize.query(
      `SELECT id FROM frameworks WHERE is_organizational = true;`,
      { transaction },
    )) as [{ id: number }[], number];
    allowedFrameworks.push(...result[0].map((f) => f.id));
  } else {
    const result = (await sequelize.query(
      `SELECT id FROM frameworks WHERE is_organizational = false;`,
      { transaction },
    )) as [{ id: number }[], number];
    allowedFrameworks.push(...result[0].map((f) => f.id));
  }
  if (projectFrameworks.includes(EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID)) {
    throw new ValidationException(
      "EU AI Act (organization) is added automatically when a use case has EU AI Act",
      "framework",
      EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID,
      { i18nKey: "EU AI Act (organization) is added automatically when a use case has EU AI Act" },
    );
  }
  for (let framework of projectFrameworks) {
    if (!allowedFrameworks.includes(framework)) {
      // An organization-wide framework on a use case, or the reverse (or an
      // id that is no framework at all): the caller's input, so a 400.
      throw new ValidationException(
        `Framework with ID ${framework} is not allowed for this project.`,
        "framework",
        framework,
        {
          i18nKey: "Framework {id} can't be used for this kind of use case",
          i18nVars: { id: String(framework) },
        },
      );
    }
  }

  const ucId = await generateNextUcId(organizationId, transaction);

  // If approval workflow is assigned, store frameworks for later creation
  const pendingFrameworks = project.approval_workflow_id ? projectFrameworks : null;
  const enableAiDataInsertion = project.approval_workflow_id
    ? project.enable_ai_data_insertion || false
    : false;

  // Sequelize would turn [] into NULL, so the roles go in as an SQL fragment.
  const roles = highRiskRolesArraySql(project.high_risk_roles, "high_risk_roles");

  const result = await sequelize.query(
    `INSERT INTO projects (
      organization_id, uc_id, project_title, owner, external_owner_name, external_owner_email, start_date, geography, target_industry, description, ai_risk_classification,
      high_risk_roles, goal, status, last_updated, last_updated_by, is_demo, is_organizational, approval_workflow_id,
      pending_frameworks, enable_ai_data_insertion, use_case_category, use_case_purpose, use_case_audience, deployment_context,
      lifecycle_stage, department
    ) VALUES (
      :organization_id, :uc_id, :project_title, :owner, :external_owner_name, :external_owner_email, :start_date, :geography, :target_industry, :description, :ai_risk_classification,
      ${roles.sql}, :goal, :status, :last_updated, :last_updated_by, :is_demo, :is_organizational, :approval_workflow_id,
      :pending_frameworks, :enable_ai_data_insertion, :use_case_category, :use_case_purpose, :use_case_audience, :deployment_context,
      :lifecycle_stage, :department
    ) RETURNING *`,
    {
      replacements: {
        organization_id: organizationId,
        uc_id: ucId,
        project_title: project.project_title,
        owner: ownership.owner,
        external_owner_name: ownership.external_owner_name,
        external_owner_email: ownership.external_owner_email,
        start_date: project.start_date,
        geography: project.geography || 1,
        ai_risk_classification: project.ai_risk_classification || null,
        goal: project.goal || null,
        target_industry: project.target_industry || null,
        description: project.description || null,
        status: project.status || "Not started",
        last_updated: new Date(Date.now()),
        last_updated_by: userId,
        is_demo: isDemo,
        is_organizational: project.is_organizational || false,
        approval_workflow_id: project.approval_workflow_id || null,
        pending_frameworks: pendingFrameworks ? JSON.stringify(pendingFrameworks) : null,
        enable_ai_data_insertion: enableAiDataInsertion,
        use_case_category: project.use_case_category || null,
        use_case_purpose: project.use_case_purpose || null,
        use_case_audience: project.use_case_audience || null,
        deployment_context: project.deployment_context || null,
        lifecycle_stage: LifecycleStage.PLANNED,
        department: department.department,
        ...roles.replacements,
      },
      mapToModel: true,
      model: ProjectModel,
      transaction,
    },
  );
  const createdProject = result[0];
  withLegacyHighRiskRole(createdProject);
  console.log("Project created with ID:", createdProject.id);
  console.log("createdProject.approval_workflow_id:", (createdProject as any).approval_workflow_id);
  (createdProject.dataValues as any)["members"] = [];
  for (let member of memberIds) {
    await sequelize.query(
      `INSERT INTO projects_members (organization_id, project_id, user_id, is_demo) VALUES (:organization_id, :project_id, :user_id, :is_demo) RETURNING *`,
      {
        replacements: {
          organization_id: organizationId,
          project_id: createdProject.id,
          user_id: member,
          is_demo: isDemo,
        },
        mapToModel: true,
        model: ProjectsMembersModel,
        transaction,
      },
    );
    (createdProject.dataValues as any)["members"].push(member);
  }
  (createdProject.dataValues as any)["framework"] = [];
  // Only create projects_frameworks records if NO approval workflow is assigned
  if (!project.approval_workflow_id) {
    for (let framework of projectFrameworks) {
      await sequelize.query(
        `INSERT INTO projects_frameworks (organization_id, project_id, framework_id, is_demo) VALUES (:organization_id, :project_id, :framework_id, :is_demo) RETURNING *`,
        {
          replacements: {
            organization_id: organizationId,
            project_id: createdProject.id,
            framework_id: framework,
            is_demo: isDemo,
          },
          mapToModel: true,
          model: ProjectFrameworksModel,
          transaction,
        },
      );
      (createdProject.dataValues as any)["framework"].push(framework);
    }
  }

  // Every action of every active automation; one flagged legacy keeps only the
  // event's first. Enqueued once the transaction commits.
  await runEventAutomations(
    organizationId,
    "project_added",
    async () =>
      buildProjectReplacements({
        ...createdProject.dataValues,
        owner_name: await resolveProjectOwnerName(
          createdProject.dataValues,
          "Unknown",
          transaction,
        ),
      }),
    { transaction, logContext: `project_added, project ${createdProject.id}` },
  );

  return createdProject;
};

export const updateProjectUpdatedByIdQuery = async (
  id: number, // this is not the project id,
  byTable:
    | "controls"
    | "answers"
    | "vendors"
    | "subclauses"
    | "annexcategories"
    | "annexcontrols_iso27001"
    | "subclauses_iso27001",
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  const queryMap = {
    controls: `SELECT pf.project_id as id FROM controls_eu c JOIN projects_frameworks pf ON pf.id = c.projects_frameworks_id AND pf.organization_id = :organizationId WHERE c.organization_id = :organizationId AND c.id = :id;`,
    answers: `SELECT pf.project_id as id FROM assessments a JOIN answers_eu ans ON ans.assessment_id = a.id AND ans.organization_id = :organizationId JOIN projects_frameworks pf ON pf.id = a.projects_frameworks_id AND pf.organization_id = :organizationId WHERE a.organization_id = :organizationId AND ans.id = :id;`,
    vendors: `SELECT project_id as id FROM vendors_projects WHERE organization_id = :organizationId AND vendor_id = :id;`,
    subclauses: `SELECT pf.project_id as id FROM subclauses_iso sc JOIN projects_frameworks pf ON pf.id = sc.projects_frameworks_id AND pf.organization_id = :organizationId WHERE sc.organization_id = :organizationId AND sc.id = :id;`,
    annexcategories: `SELECT pf.project_id as id FROM annexcategories_iso a JOIN projects_frameworks pf ON pf.id = a.projects_frameworks_id AND pf.organization_id = :organizationId WHERE a.organization_id = :organizationId AND a.id = :id;`,
    subclauses_iso27001: `SELECT pf.project_id as id FROM subclauses_iso27001 sc JOIN projects_frameworks pf ON pf.id = sc.projects_frameworks_id AND pf.organization_id = :organizationId WHERE sc.organization_id = :organizationId AND sc.id = :id;`,
    annexcontrols_iso27001: `SELECT pf.project_id as id FROM annexcontrols_iso27001 a JOIN projects_frameworks pf ON pf.id = a.projects_frameworks_id AND pf.organization_id = :organizationId WHERE a.organization_id = :organizationId AND a.id = :id;`,
  };
  const query = queryMap[byTable];
  const result = (await sequelize.query(query, {
    replacements: { organizationId, id },
    transaction,
  })) as [{ id: number }[], number];
  if (result[0].length > 0) {
    const projectIds = result[0].map(({ id }) => id);
    await sequelize.query(
      `UPDATE projects SET last_updated = :last_updated WHERE organization_id = :organizationId AND id IN (:project_ids);`,
      {
        replacements: {
          organizationId,
          last_updated: new Date(),
          project_ids: projectIds,
        },
        transaction,
      },
    );
  }
};

/** The project columns updateProjectByIdQuery writes when the input holds them. */
const PROJECT_UPDATE_COLUMNS = [
  "project_title",
  "owner",
  "external_owner_name",
  "external_owner_email",
  "start_date",
  "ai_risk_classification",
  "goal",
  "geography",
  "target_industry",
  "description",
  "last_updated",
  "last_updated_by",
  "status",
  "use_case_category",
  "use_case_purpose",
  "use_case_audience",
  "deployment_context",
  // #4904: without this, attaching an approval workflow on edit was
  // silently dropped (the INSERT list has it; the update list did not).
  "approval_workflow_id",
] as const;

/** Stamped by the server on an update; on their own they change nothing. */
const UPDATE_STAMP_COLUMNS: readonly string[] = ["last_updated", "last_updated_by"];

/**
 * Whether an update input writes at least one real project column: not the
 * members (a separate table) and not the last updated stamps. A members-only
 * update is not a project update, so it is not stamped and does not fire
 * the "project updated" automation.
 */
export function hasProjectColumnUpdate(input: object): boolean {
  const fields = input as Record<string, unknown>;
  return [...PROJECT_UPDATE_COLUMNS, "high_risk_roles"].some(
    (column) => !UPDATE_STAMP_COLUMNS.includes(column) && fields[column] !== undefined,
  );
}

export const updateProjectByIdQuery = async (
  id: number,
  project: Partial<ProjectModel>,
  /** The full member list to store, or undefined to leave members unchanged. */
  members: number[] | undefined,
  organizationId: number,
  transaction: Transaction,
  { requireOwner = false }: OwnerRuleOptions = {},
): Promise<(IProjectAttributes & { members: number[] }) | null> => {
  // Lock the row before touching members. If it was deleted after the caller's
  // existence check, return null (404) rather than failing the member INSERT on
  // the projects foreign key (500).
  const locked = await sequelize.query(
    `SELECT id FROM projects WHERE organization_id = :organizationId AND id = :id FOR UPDATE`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT, transaction },
  );
  if (locked.length === 0) return null;
  const oldProject = await getProjectByIdQuery(id, organizationId);
  // Selecting one kind of owner clears the other; checked against the locked row.
  Object.assign(project, resolveOwnerForUpdate(project, oldProject ?? {}, { requireOwner }));
  await assertOwnerInOrganization(project.owner, organizationId, transaction);
  // A partial update (e.g. only ai_risk_classification or status) must not
  // touch members: treating a missing list as [] removed every member.
  // Ids are normalised before diffing; otherwise "7" never matched 7 and every
  // save deleted and re-inserted all members.
  const memberIds =
    members !== undefined
      ? await normaliseMemberIds(members, organizationId, transaction)
      : undefined;
  const currentMembers = memberIds
    ? (await getCurrentProjectMembers(id, organizationId, transaction)).map(Number)
    : [];
  const deletedMembers = memberIds ? currentMembers.filter((m) => !memberIds.includes(m)) : [];
  const newMembers = memberIds ? memberIds.filter((m) => !currentMembers.includes(m)) : [];

  for (let member of deletedMembers) {
    await sequelize.query(
      `DELETE FROM projects_members WHERE organization_id = :organizationId AND user_id = :user_id AND project_id = :project_id`,
      {
        replacements: { organizationId, user_id: member, project_id: id },
        mapToModel: true,
        model: ProjectsMembersModel,
        type: QueryTypes.DELETE,
        transaction,
      },
    );
  }

  for (let member of newMembers) {
    await sequelize.query(
      `INSERT INTO projects_members (organization_id, project_id, user_id) VALUES (:organizationId, :project_id, :user_id);`,
      {
        replacements: { organizationId, user_id: member, project_id: id },
        mapToModel: true,
        model: ProjectsMembersModel,
        transaction,
      },
    );
  }

  const updateProject: Partial<Record<keyof ProjectModel, any>> & { organizationId?: number } = {};
  // Checked after the owner is resolved, which can add ownership columns.
  const changesProjectColumns = hasProjectColumnUpdate(project);
  const setParts = PROJECT_UPDATE_COLUMNS.filter((f) => {
    // Include fields that are explicitly provided, including null, 0, or empty string
    if (project[f as keyof ProjectModel] !== undefined) {
      updateProject[f as keyof ProjectModel] = project[f as keyof ProjectModel];
      return true;
    }
    return false;
  }).map((f) => `${f} = :${f}`);
  if (project.high_risk_roles !== undefined) {
    // Sequelize would turn [] into NULL, so the roles go in as an SQL fragment.
    const roles = highRiskRolesArraySql(
      normalizeHighRiskRoles(project.high_risk_roles),
      "high_risk_roles",
    );
    setParts.push(`high_risk_roles = ${roles.sql}`);
    Object.assign(updateProject, roles.replacements);
  }
  // A new external owner is told they will get reminders, so one already sent
  // to the previous owner must not hold theirs back for a whole interval.
  if (
    project.external_owner_email &&
    project.external_owner_email !== oldProject?.external_owner_email
  ) {
    setParts.push("confirmation_reminded_at = NULL");
  }
  const setClause = setParts.join(", ");

  // With no column to change (e.g. a members-only update), "UPDATE projects SET WHERE"
  // is invalid SQL; read the row instead so the caller still gets the project back.
  const query = setClause
    ? `UPDATE projects SET ${setClause} WHERE organization_id = :organizationId AND id = :id RETURNING *;`
    : `SELECT * FROM projects WHERE organization_id = :organizationId AND id = :id;`;

  updateProject.id = id;
  updateProject.organizationId = organizationId;

  const result = await sequelize.query(query, {
    replacements: updateProject,
    mapToModel: true,
    model: ProjectModel,
    transaction,
  });

  const updatedProject = result[0];
  // Row gone (e.g. deleted concurrently): let the caller send 404 rather than
  // failing below on updatedProject.dataValues.
  if (!updatedProject) return null;
  withLegacyHighRiskRole(updatedProject);
  const updatedMembers = (await getCurrentProjectMembers(id, organizationId, transaction)).map(
    Number,
  );
  // No project column changed (e.g. members only): nothing for "project updated"
  // to report, even when a caller stamped last_updated. Otherwise every action
  // of every active automation; one flagged legacy keeps only the event's
  // first. Enqueued once the transaction commits.
  if (changesProjectColumns) {
    await runEventAutomations(
      organizationId,
      "project_updated",
      async () =>
        buildProjectUpdateReplacements(oldProject, {
          ...updatedProject.dataValues,
          owner_name: await resolveProjectOwnerName(
            updatedProject.dataValues,
            "Unknown",
            transaction,
          ),
        }),
      { transaction, logContext: `project_updated, project ${id}` },
    );
  }
  return {
    ...updatedProject.dataValues,
    members: updatedMembers,
  };
};

const deleteTable = async (
  entity: string,
  foreignKey: string,
  id: number,
  organizationId: number,
  transaction: Transaction,
) => {
  let tableToDelete = entity;
  if (entity === "vendors") {
    tableToDelete = "vendors_projects";
  }
  await sequelize.query(
    `DELETE FROM ${tableToDelete} WHERE organization_id = :organizationId AND ${foreignKey} = :x;`,
    {
      replacements: { organizationId, x: id },
      mapToModel: true,
      type: QueryTypes.DELETE,
      transaction,
    },
  );
};

export const deleteHelper = async (
  childObject: Record<string, any>,
  parent_id: number,
  organizationId: number,
  transaction: Transaction,
) => {
  const childTableName = Object.keys(childObject).filter(
    (k) => !["foreignKey", "model"].includes(k),
  )[0];
  let childIds: any = {};
  if (
    childTableName !== "projects_members" &&
    childTableName !== "projects_frameworks" &&
    childTableName !== "projects_risks"
  ) {
    if (childTableName === "vendors") {
      childIds = await sequelize.query(
        `SELECT vendor_id FROM vendors_projects WHERE organization_id = :organizationId AND project_id = :project_id`,
        {
          replacements: { organizationId, project_id: parent_id },
          mapToModel: true,
          model: VendorsProjectsModel,
          transaction,
        },
      );
    } else {
      childIds = await sequelize.query(
        `SELECT id FROM ${childTableName} WHERE organization_id = :organizationId AND ${childObject[childTableName].foreignKey} = :x`,
        {
          replacements: { organizationId, x: parent_id },
          mapToModel: true,
          model: childObject[childTableName].model,
          transaction,
        },
      );
    }
  }
  await Promise.all(
    Object.keys(childObject[childTableName])
      .filter((k) => !["foreignKey", "model"].includes(k))
      .map(async (k) => {
        for (let ch of childIds) {
          let childId = ch.id;
          if (childTableName === "vendors") childId = ch.vendor_id;
          await deleteHelper(
            { [k]: childObject[childTableName][k] },
            childId,
            organizationId,
            transaction,
          );
        }
      }),
  );
  await deleteTable(
    childTableName,
    childObject[childTableName].foreignKey,
    parent_id,
    organizationId,
    transaction,
  );
};

/**
 * Lock a project row for deletion (SELECT ... FOR UPDATE) and say whether it
 * exists in the organization. Every path that deletes a project calls this as
 * the first statement of its transaction, before anything that touches rows
 * referencing the project (approval requests, change history, children), so
 * all of them take the project lock first and cannot deadlock with each
 * other. Calling it again in the same transaction is a no-op that returns the
 * same answer.
 */
export const lockProjectForDelete = async (
  projectId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> => {
  const rows = (await sequelize.query(
    `SELECT id FROM projects WHERE id = :id AND organization_id = :organizationId FOR UPDATE;`,
    { replacements: { id: projectId, organizationId }, type: QueryTypes.SELECT, transaction },
  )) as Array<{ id: number }>;
  return rows.length > 0;
};

/**
 * A use case's stored approval workflow, read with a row lock inside
 * `transaction`. Two saves that change the workflow then decide one after
 * the other: the second waits for the first to commit and sees its workflow,
 * so they cannot each open a pending request. Null when the use case is not
 * in this organization.
 */
export const lockUseCaseWorkflowQuery = async (
  projectId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<{ approval_workflow_id: number | null } | null> => {
  const rows = (await sequelize.query(
    `SELECT approval_workflow_id FROM projects
      WHERE id = :id AND organization_id = :organizationId
      FOR UPDATE`,
    { replacements: { id: projectId, organizationId }, type: QueryTypes.SELECT, transaction },
  )) as Array<{ approval_workflow_id: number | string | null }>;
  if (rows.length === 0) return null;
  const id = rows[0].approval_workflow_id;
  return { approval_workflow_id: id == null ? null : Number(id) };
};

/** The use case fields an approval request is opened from (request name, entity data). */
export interface UseCaseApprovalSnapshot {
  id: number;
  project_title: string;
  owner: number | null;
  ai_risk_classification: string | null;
  approval_workflow_id: number | null;
}

/**
 * The fields createUseCaseApprovalRequest reads, inside the caller's
 * transaction: after lockUseCaseWorkflowQuery they are read under that row
 * lock, on the transaction's connection, so they are current and no second
 * pool connection is taken while the lock is held. Null when the use case is
 * not in the organization.
 */
export const getUseCaseApprovalSnapshotQuery = async (
  projectId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<UseCaseApprovalSnapshot | null> => {
  const rows = (await sequelize.query(
    `SELECT id, project_title, owner, ai_risk_classification, approval_workflow_id
       FROM projects
      WHERE id = :id AND organization_id = :organizationId`,
    { replacements: { id: projectId, organizationId }, type: QueryTypes.SELECT, transaction },
  )) as Array<{
    id: number | string;
    project_title: string;
    owner: number | string | null;
    ai_risk_classification: string | null;
    approval_workflow_id: number | string | null;
  }>;
  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    id: Number(row.id),
    project_title: row.project_title,
    owner: row.owner == null ? null : Number(row.owner),
    ai_risk_classification: row.ai_risk_classification,
    approval_workflow_id:
      row.approval_workflow_id == null ? null : Number(row.approval_workflow_id),
  };
};

/** A use case's approval workflow, as GET /api/v1/projects/:id/approval-workflow returns it. */
export interface UseCaseApprovalWorkflowRow {
  approval_workflow_id: number | null;
  workflow_title: string | null;
  /**
   * False once the workflow is archived, or when the stored workflow is not
   * found in the organization (then workflow_title is null); null when no
   * workflow is attached.
   */
  workflow_is_active: boolean | null;
}

/**
 * The approval workflow attached to a use case, with its title and whether it
 * is still active (archived workflows keep their row). Both tables are scoped
 * to the organization. Null when the use case is not in the organization.
 */
export const getUseCaseApprovalWorkflowQuery = async (
  projectId: number,
  organizationId: number,
): Promise<UseCaseApprovalWorkflowRow | null> => {
  const rows = (await sequelize.query(
    `SELECT p.approval_workflow_id, aw.workflow_title, aw.is_active
       FROM projects p
       LEFT JOIN approval_workflows aw
         ON aw.id = p.approval_workflow_id AND aw.organization_id = :organizationId
      WHERE p.id = :id AND p.organization_id = :organizationId`,
    { replacements: { id: projectId, organizationId }, type: QueryTypes.SELECT },
  )) as Array<{
    approval_workflow_id: number | string | null;
    workflow_title: string | null;
    is_active: boolean | null;
  }>;
  if (rows.length === 0) return null;
  const row = rows[0];
  if (row.approval_workflow_id == null) {
    return { approval_workflow_id: null, workflow_title: null, workflow_is_active: null };
  }
  // A stored id the organization-scoped join does not find is still attached
  // (changing it withdraws its request), but cannot be used: no title, inactive.
  const found = row.workflow_title != null;
  return {
    approval_workflow_id: Number(row.approval_workflow_id),
    workflow_title: found ? row.workflow_title : null,
    workflow_is_active: found ? row.is_active === true : false,
  };
};

/**
 * Whether the use case's FRIA and CE marking hold any work. Opening either
 * tab creates a blank record (FRIA with its 10 rights rows, CE marking with
 * its conformity steps and a 'create' audit row), so a record existing is not
 * enough: work means an edit or something linked to it. Read only, so the use
 * case page can decide which of the two tabs to show without creating them.
 * Null when the use case is not in the organization.
 */
export const getEuAiActWorkQuery = async (
  projectId: number,
  organizationId: number,
): Promise<{ fria: boolean; ce_marking: boolean } | null> => {
  const rows = (await sequelize.query(
    `SELECT
       EXISTS (
         SELECT 1 FROM fria_assessments fa
          WHERE fa.project_id = p.id AND fa.organization_id = :organizationId
            AND (
              fa.updated_by IS NOT NULL
              OR fa.updated_at > fa.created_at
              OR fa.version > 1
              OR COALESCE(fa.status, 'draft') <> 'draft'
              OR EXISTS (SELECT 1 FROM fria_risk_items ri
                          WHERE ri.fria_id = fa.id AND ri.organization_id = :organizationId)
              OR EXISTS (SELECT 1 FROM fria_model_links ml
                          WHERE ml.fria_id = fa.id AND ml.organization_id = :organizationId)
              OR EXISTS (SELECT 1 FROM fria_snapshots fs
                          WHERE fs.fria_id = fa.id AND fs.organization_id = :organizationId)
              OR EXISTS (SELECT 1 FROM file_entity_links fel
                          WHERE fel.framework_type = 'fria' AND fel.entity_id = fa.id
                            AND fel.organization_id = :organizationId)
            )
       ) AS fria,
       EXISTS (
         SELECT 1 FROM ce_markings cm
          WHERE cm.project_id = p.id AND cm.organization_id = :organizationId
            AND (
              EXISTS (SELECT 1 FROM ce_marking_audit_trail cat
                       WHERE cat.ce_marking_id = cm.id AND cat.organization_id = :organizationId
                         AND COALESCE(cat.change_type, '') <> 'create')
              OR EXISTS (SELECT 1 FROM ce_marking_policies cp
                          WHERE cp.ce_marking_id = cm.id AND cp.organization_id = :organizationId)
              OR EXISTS (SELECT 1 FROM ce_marking_evidences ce
                          WHERE ce.ce_marking_id = cm.id AND ce.organization_id = :organizationId)
              OR EXISTS (SELECT 1 FROM ce_marking_incidents ci
                          WHERE ci.ce_marking_id = cm.id AND ci.organization_id = :organizationId)
            )
       ) AS ce_marking
     FROM projects p
    WHERE p.id = :id AND p.organization_id = :organizationId`,
    { replacements: { id: projectId, organizationId }, type: QueryTypes.SELECT },
  )) as Array<{ fria: boolean; ce_marking: boolean }>;
  if (rows.length === 0) return null;
  return { fria: rows[0].fria === true, ce_marking: rows[0].ce_marking === true };
};

/**
 * Delete a project and everything that hangs off it. The project row is
 * locked (FOR UPDATE) before any child row is touched. The project_deleted
 * automations are queued only once the transaction commits, so they never
 * fire for a project that survived a rollback.
 */
export const deleteProjectByIdQuery = async (
  id: number,
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> => {
  // The project lock comes before any child row. If the caller already holds
  // it (deleteProjectWithSideEffects), this is a cheap no-op.
  await lockProjectForDelete(id, organizationId, transaction);
  const frameworks = await sequelize.query(
    `SELECT framework_id FROM projects_frameworks WHERE organization_id = :organizationId AND project_id = :project_id`,
    {
      replacements: { organizationId, project_id: id },
      mapToModel: true,
      model: ProjectFrameworksModel,
      transaction,
    },
  );
  const dependantEntities = [
    { files: { foreignKey: "project_id", model: FileModel } },
    { projects_risks: { foreignKey: "project_id", model: RiskModel } },
    {
      projects_members: {
        foreignKey: "project_id",
        model: ProjectsMembersModel,
      },
    },
  ];
  for (let entity of dependantEntities) {
    await deleteHelper(entity, id, organizationId, transaction);
  }
  await Promise.all(
    frameworks.map(({ framework_id }) => {
      const deleteFunction = frameworkDeletionMap[framework_id];
      if (!deleteFunction) {
        throw new Error(`Unsupported framework_id encountered: ${framework_id}`);
      }
      return deleteFunction(id, organizationId, transaction);
    }),
  );
  // Imported framework links are not in projects_frameworks (#5254): remove
  // them and their evidence links here.
  await deleteProjectImportedFrameworksQuery(id, organizationId, transaction);

  await deleteAllCustomFieldValuesForEntityQuery("project", id, organizationId, transaction);

  const result = await sequelize.query(
    `DELETE FROM projects WHERE organization_id = :organizationId AND id = :id RETURNING *`,
    {
      replacements: { organizationId, id },
      mapToModel: true,
      model: ProjectModel,
      type: QueryTypes.DELETE,
      transaction,
    },
  );
  const deletedProject = result[0];

  // The automation is optional: its lookup runs in a savepoint (contained),
  // so a failure there is logged and never aborts the delete's transaction.
  // Every action of every active automation; one flagged legacy keeps only
  // the event's first. Queued once the transaction commits.
  if (deletedProject && (deletedProject.owner || deletedProject.external_owner_name)) {
    await runEventAutomations(
      organizationId,
      "project_deleted",
      async () =>
        buildProjectReplacements({
          ...deletedProject,
          owner_name: await resolveProjectOwnerName(deletedProject, "Unknown", transaction),
        }),
      { transaction, contained: true, logContext: `project_deleted, project ${id}` },
    );
  }

  return result.length > 0;
};

export const calculateProjectRisks = async (
  project_id: number,
  organizationId: number,
): Promise<
  {
    risk_level_autocalculated: string;
    count: string;
  }[]
> => {
  const result = await sequelize.query<{
    risk_level_autocalculated: string;
    count: string;
  }>(
    `SELECT ${effectiveRiskLevelSql("r")} AS risk_level_autocalculated, count(*) AS count
     FROM risks r
     JOIN projects_risks pr ON r.id = pr.risk_id AND pr.organization_id = :organizationId
     WHERE r.organization_id = :organizationId AND r.is_deleted = false AND pr.project_id = :project_id
     GROUP BY ${effectiveRiskLevelSql("r")}`,
    {
      replacements: { organizationId, project_id },
      type: QueryTypes.SELECT,
    },
  );
  return result;
};

export const calculateVendirRisks = async (
  project_id: number,
  organizationId: number,
): Promise<
  {
    risk_level: string;
    count: string;
  }[]
> => {
  const result = await sequelize.query<{ risk_level: string; count: string }>(
    `SELECT risk_level, count(*) AS count FROM vendorrisks WHERE organization_id = :organizationId AND project_id = :project_id GROUP BY risk_level`,
    {
      replacements: { organizationId, project_id },
      type: QueryTypes.SELECT,
    },
  );
  return result;
};

/**
 * Gets current project members to identify newly added ones
 * @param projectId - The project ID to get members for
 * @param organizationId - The organization ID for tenant isolation
 * @param transaction - Optional transaction for database consistency
 * @returns Array of user IDs that are currently members of the project
 */
export const getCurrentProjectMembers = async (
  projectId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<number[]> => {
  const currentMembersResult = await sequelize.query(
    `SELECT user_id FROM projects_members WHERE organization_id = :organizationId AND project_id = :project_id`,
    {
      replacements: { organizationId, project_id: projectId },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return (currentMembersResult as any[]).map((m) => m.user_id);
};
