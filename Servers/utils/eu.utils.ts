import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import { AnswerEU, AnswerEUModel } from "../domain.layer/frameworks/EU-AI-Act/answerEU.model";
import {
  AssessmentEU,
  AssessmentEUModel,
} from "../domain.layer/frameworks/EU-AI-Act/assessmentEU.model";
import { ControlCategoryStructEUModel } from "../domain.layer/frameworks/EU-AI-Act/controlCategoryStructEU.model";
import { ControlEU, ControlEUModel } from "../domain.layer/frameworks/EU-AI-Act/controlEU.model";
import { ControlStructEUModel } from "../domain.layer/frameworks/EU-AI-Act/controlStructEU.model";
import { QuestionStructEUModel } from "../domain.layer/frameworks/EU-AI-Act/questionStructEU.model";
import {
  SubcontrolEU,
  SubcontrolEUModel,
} from "../domain.layer/frameworks/EU-AI-Act/subControlEU.model";
import { SubtopicStructEUModel } from "../domain.layer/frameworks/EU-AI-Act/subTopicStructEU.model";
import { TopicStructEUModel } from "../domain.layer/frameworks/EU-AI-Act/topicStructEU.model";
import { Topics } from "../structures/EU-AI-Act/assessment-tracker/topics.struct";
import { ControlCategories } from "../structures/EU-AI-Act/compliance-tracker/controlCategories.struct";
import {
  EU_AI_ACT_ORGANIZATION_CONTROLS,
  EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID,
  EU_AI_ACT_ORGANIZATION_QUESTIONS,
} from "../structures/EU-AI-Act-Organization/euAiActOrganization";
import { EU_AI_ACT_FRAMEWORK_ID } from "./validations/projectValidation.utils";
import { ProjectFrameworksModel } from "../domain.layer/models/projectFrameworks/projectFrameworks.model";
import { STATUSES_ANSWERS, STATUSES_COMPLIANCE } from "../types/status.type";
import { AnswerEURisksModel } from "../domain.layer/frameworks/EU-AI-Act/answerEURisks.model";
import { validateRiskArray } from "./utility.utils";
import { structItemInEuAiActSql, structItemInFrameworkSql } from "./euAiActStructItem.sql";
import { getEvidenceFilesForEntities } from "./files/evidenceFiles.utils";
import { logStructured } from "./logger/fileLogger";
import { demoDueDate } from "./demoSeedFields";
import { highRiskRolesArraySql, normalizeHighRiskRoles } from "./highRiskRoles.utils";
import { recordUpdateChanges, writtenValues } from "./changeHistory.base.utils";
import { ProjectViewer, projectVisibilitySql } from "./projectVisibility.utils";

// Skips the questions moved to EU AI Act (organization), as createNewAnswersEUQuery
// does, so the two stay paired by position.
const getDemoAnswers = (): string[] => {
  const answers = [];
  for (let topic of Topics) {
    for (let subTopic of topic.subtopics) {
      const moved = EU_AI_ACT_ORGANIZATION_QUESTIONS[topic.order_no]?.[subTopic.order_no] ?? [];
      for (let question of subTopic.questions) {
        if (!moved.includes(question.order_no)) answers.push(question.answer);
      }
    }
  }
  return answers;
};

// Skips the controls moved to EU AI Act (organization), as createNewControlsQuery
// does, so the two stay paired by position.
const getDemoControls = (): object[] => {
  let controls: object[] = [];
  for (let controlCategory of ControlCategories) {
    const moved = EU_AI_ACT_ORGANIZATION_CONTROLS[controlCategory.order_no] ?? [];
    controls = controls.concat(
      controlCategory.controls.filter((control) => !moved.includes(control.order_no)),
    );
  }
  return controls;
};

const findIsDemo = async (
  tableName: string,
  id: number,
  organizationId: number,
  transaction: Transaction,
) => {
  const result = (await sequelize.query(
    `SELECT is_demo FROM ${tableName} WHERE organization_id = :organizationId AND id = :id`,
    {
      replacements: { organizationId, id },
      transaction,
    },
  )) as [{ is_demo: boolean }[], number];
  return result[0][0].is_demo;
};

export const countAnswersEUByProjectId = async (
  projectFrameworkId: number,
  organizationId: number,
): Promise<{
  totalAssessments: string;
  answeredAssessments: string;
}> => {
  const result = await sequelize.query(
    `SELECT COUNT(*) AS "totalAssessments", COUNT(CASE WHEN ans.status = 'Done' THEN 1 END) AS "answeredAssessments" FROM
      assessments a JOIN answers_eu ans ON a.organization_id = ans.organization_id AND a.id = ans.assessment_id
      JOIN questions_struct_eu q ON q.id = ans.question_id
      JOIN projects_frameworks pf ON pf.organization_id = a.organization_id AND pf.id = a.projects_frameworks_id
      WHERE a.organization_id = :organizationId AND a.projects_frameworks_id = :projects_frameworks_id
        AND ${structItemInFrameworkSql("q", "pf.framework_id")};`,
    {
      replacements: { organizationId, projects_frameworks_id: projectFrameworkId },
      type: QueryTypes.SELECT,
    },
  );
  return result[0] as {
    totalAssessments: string;
    answeredAssessments: string;
  };
};

export const countSubControlsEUByProjectId = async (
  projectFrameworkId: number,
  organizationId: number,
): Promise<{
  totalSubcontrols: string;
  doneSubcontrols: string;
}> => {
  const visibleCategoryIds = await getVisibleEuCategoryIdsForProject(
    projectFrameworkId,
    organizationId,
  );
  if (visibleCategoryIds.length === 0) {
    return { totalSubcontrols: "0", doneSubcontrols: "0" };
  }

  const result = await sequelize.query(
    `SELECT COUNT(*) AS "totalSubcontrols",
            COUNT(CASE WHEN sc.status = 'Done' THEN 1 END) AS "doneSubcontrols"
     FROM controls_eu c
     JOIN subcontrols_eu sc
       ON c.organization_id = sc.organization_id AND c.id = sc.control_id
     JOIN controls_struct_eu cs ON c.control_meta_id = cs.id
     JOIN projects_frameworks pf ON pf.organization_id = c.organization_id AND pf.id = c.projects_frameworks_id
     WHERE c.organization_id = :organizationId
       AND c.projects_frameworks_id = :projects_frameworks_id
       AND cs.control_category_id IN (:visibleCategoryIds)
       AND ${structItemInFrameworkSql("cs", "pf.framework_id")};`,
    {
      replacements: {
        organizationId,
        projects_frameworks_id: projectFrameworkId,
        visibleCategoryIds,
      },
      type: QueryTypes.SELECT,
    },
  );
  return result[0] as {
    totalSubcontrols: string;
    doneSubcontrols: string;
  };
};

/**
 * Batched countAnswersEUByProjectId for many project frameworks: one GROUP BY
 * query instead of one per pairing. Pairings without answers are absent from
 * the result; callers treat them as zeros.
 */
export const countAnswersEUByProjectFrameworkIds = async (
  projectFrameworkIds: number[],
  organizationId: number,
): Promise<Map<number, { totalAssessments: number; answeredAssessments: number }>> => {
  const counts = new Map<number, { totalAssessments: number; answeredAssessments: number }>();
  if (projectFrameworkIds.length === 0) return counts;
  const rows = (await sequelize.query(
    `SELECT a.projects_frameworks_id AS pf_id,
            COUNT(*)::int AS "total",
            COUNT(CASE WHEN ans.status = 'Done' THEN 1 END)::int AS "answered"
     FROM
      assessments a JOIN answers_eu ans ON a.organization_id = ans.organization_id AND a.id = ans.assessment_id
      JOIN questions_struct_eu q ON q.id = ans.question_id
      JOIN projects_frameworks pf ON pf.organization_id = a.organization_id AND pf.id = a.projects_frameworks_id
      WHERE a.organization_id = :organizationId AND a.projects_frameworks_id IN (:projectFrameworkIds)
        AND ${structItemInFrameworkSql("q", "pf.framework_id")}
      GROUP BY a.projects_frameworks_id;`,
    {
      replacements: { organizationId, projectFrameworkIds },
      type: QueryTypes.SELECT,
    },
  )) as { pf_id: number; total: number; answered: number }[];
  for (const row of rows) {
    counts.set(Number(row.pf_id), {
      totalAssessments: row.total,
      answeredAssessments: row.answered,
    });
  }
  return counts;
};

/**
 * Batched countSubControlsEUByProjectId for many project frameworks: resolves
 * the visible categories of every pairing with three reads (pairing rows,
 * struct control placements, category tier/role tags), then one GROUP BY count
 * filtered by each pairing's visible categories.
 */
export const countSubControlsEUByProjectFrameworkIds = async (
  projectFrameworkIds: number[],
  organizationId: number,
): Promise<Map<number, { totalSubcontrols: number; doneSubcontrols: number }>> => {
  const counts = new Map<number, { totalSubcontrols: number; doneSubcontrols: number }>();
  if (projectFrameworkIds.length === 0) return counts;

  const projectRows = (await sequelize.query(
    `SELECT pf.id AS pf_id, p.high_risk_roles AS roles, p.ai_risk_classification AS tier, pf.framework_id
     FROM projects_frameworks pf
     JOIN projects p ON p.id = pf.project_id AND p.organization_id = pf.organization_id
     WHERE pf.id IN (:projectFrameworkIds) AND pf.organization_id = :organizationId;`,
    {
      replacements: { projectFrameworkIds, organizationId },
      type: QueryTypes.SELECT,
    },
  )) as { pf_id: number; roles: string[] | null; tier: string; framework_id: number }[];

  // Which categories hold a control of which framework (shared struct table)
  const structPairs = (await sequelize.query(
    `SELECT DISTINCT control_category_id, COALESCE(moved_to_framework_id, ${EU_AI_ACT_FRAMEWORK_ID}) AS framework_id
     FROM controls_struct_eu;`,
    { type: QueryTypes.SELECT },
  )) as { control_category_id: number; framework_id: number }[];
  const structFrameworksByCategory = new Map<number, Set<number>>();
  for (const pair of structPairs) {
    const bucket = structFrameworksByCategory.get(pair.control_category_id);
    if (bucket) {
      bucket.add(pair.framework_id);
    } else {
      structFrameworksByCategory.set(pair.control_category_id, new Set([pair.framework_id]));
    }
  }

  const categoryRows = (await sequelize.query(
    `SELECT cc.id,
            COALESCE(array_agg(DISTINCT rt.name) FILTER (WHERE rt.name IS NOT NULL), '{}') AS tiers,
            COALESCE(array_agg(DISTINCT r.name) FILTER (WHERE r.name IS NOT NULL), '{}') AS roles
     FROM controlcategories_struct_eu cc
     JOIN frameworks f ON f.id = cc.framework_id
     LEFT JOIN controlcategories_struct_eu__risk_tiers cct ON cct.control_category_id = cc.id
     LEFT JOIN eu_act_risk_tiers rt ON rt.id = cct.risk_tier_id
     LEFT JOIN controlcategories_struct_eu__roles ccr ON ccr.control_category_id = cc.id
     LEFT JOIN eu_act_roles r ON r.id = ccr.role_id
     WHERE f.name = 'EU AI Act'
     GROUP BY cc.id;`,
    { type: QueryTypes.SELECT },
  )) as { id: number; tiers: string[]; roles: string[] }[];

  // Same visibility rule as getVisibleEuCategoryIdsForProject, computed per
  // pairing in memory.
  const ROLE_FILTERED_TIERS = new Set(["High risk", "GPAI"]);
  const visiblePairs: { pfId: number; categoryId: number }[] = [];
  for (const project of projectRows) {
    const projectRoles = normalizeHighRiskRoles(project.roles);
    const applyRoleFilter = ROLE_FILTERED_TIERS.has(project.tier);
    for (const category of categoryRows) {
      if (!structFrameworksByCategory.get(category.id)?.has(project.framework_id)) continue;
      if (project.framework_id !== EU_AI_ACT_FRAMEWORK_ID) {
        visiblePairs.push({ pfId: project.pf_id, categoryId: category.id });
        continue;
      }
      if (category.tiers.includes("General Risk")) {
        visiblePairs.push({ pfId: project.pf_id, categoryId: category.id });
        continue;
      }
      if (!category.tiers.includes(project.tier)) continue;
      if (!applyRoleFilter || projectRoles.some((role) => category.roles.includes(role))) {
        visiblePairs.push({ pfId: project.pf_id, categoryId: category.id });
      }
    }
  }

  if (visiblePairs.length === 0) return counts;

  const replacements: Record<string, any> = { organizationId, projectFrameworkIds };
  const pairClauses = visiblePairs.map((pair, i) => {
    replacements[`pf_${i}`] = pair.pfId;
    replacements[`cc_${i}`] = pair.categoryId;
    return `(:pf_${i}, :cc_${i})`;
  });

  const rows = (await sequelize.query(
    `SELECT c.projects_frameworks_id AS pf_id,
            COUNT(*)::int AS "total",
            COUNT(CASE WHEN sc.status = 'Done' THEN 1 END)::int AS "done"
     FROM controls_eu c
     JOIN subcontrols_eu sc
       ON c.organization_id = sc.organization_id AND c.id = sc.control_id
     JOIN controls_struct_eu cs ON c.control_meta_id = cs.id
     JOIN projects_frameworks pf ON pf.organization_id = c.organization_id AND pf.id = c.projects_frameworks_id
     WHERE c.organization_id = :organizationId
       AND c.projects_frameworks_id IN (:projectFrameworkIds)
       AND (c.projects_frameworks_id, cs.control_category_id) IN (VALUES ${pairClauses.join(", ")})
       AND ${structItemInFrameworkSql("cs", "pf.framework_id")}
     GROUP BY c.projects_frameworks_id;`,
    {
      replacements,
      type: QueryTypes.SELECT,
    },
  )) as { pf_id: number; total: number; done: number }[];
  for (const row of rows) {
    counts.set(Number(row.pf_id), {
      totalSubcontrols: row.total,
      doneSubcontrols: row.done,
    });
  }
  return counts;
};

export const getTopicByIdForProjectQuery = async (
  topicStructId: number,
  projectFrameworkId: number,
  organizationId: number,
  viewer?: ProjectViewer,
): Promise<TopicStructEUModel | null> => {
  const assessmentResult = (await sequelize.query(
    `SELECT id FROM assessments WHERE organization_id = :organizationId AND projects_frameworks_id = :projects_frameworks_id`,
    {
      replacements: { organizationId, projects_frameworks_id: projectFrameworkId },
    },
  )) as [{ id: number }[], number];

  // Check if assessment exists for this project framework
  if (!assessmentResult[0] || !assessmentResult[0][0]) {
    return null;
  }
  const assessmentId = assessmentResult[0][0].id;

  const topics = await sequelize.query(`SELECT * FROM topics_struct_eu WHERE id = :topic_id;`, {
    replacements: { topic_id: topicStructId },
    mapToModel: true,
    model: TopicStructEUModel,
  });

  // Check if topic exists
  const topic = topics[0];
  if (!topic) {
    return null;
  }

  const subtopicStruct = await getAllSubTopicsQuery(topic.id!, organizationId);
  (topic.dataValues as any).subTopics = subtopicStruct;
  const questionAnswers = await getQuestionsBySubTopicStructIdsQuery(
    subtopicStruct.map((st) => st.id!),
    assessmentId,
    organizationId,
    null,
    viewer,
  );
  const questionsBySubTopic = new Map<number, typeof questionAnswers>();
  for (const question of questionAnswers) {
    const bucket = questionsBySubTopic.get(question.subtopic_id!);
    if (bucket) {
      bucket.push({ ...question });
    } else {
      questionsBySubTopic.set(question.subtopic_id!, [{ ...question }]);
    }
  }
  for (let subtopic of subtopicStruct) {
    (subtopic.dataValues as any).questions = questionsBySubTopic.get(subtopic.id!) ?? [];
  }
  return topic;
};

type ComplianceStatus = "Waiting" | "In progress" | "Done";

export const deriveControlStatus = (
  subcontrolStatuses: (ComplianceStatus | null | undefined)[],
): ComplianceStatus => {
  if (subcontrolStatuses.length === 0) return "Waiting";
  if (subcontrolStatuses.every((s) => s === "Done")) return "Done";
  if (subcontrolStatuses.every((s) => s === "Waiting" || s == null)) return "Waiting";
  return "In progress";
};

// Moved to user.utils; re-exported for existing importers.
export { findUsersNotInOrganization } from "./user.utils";

/**
 * SQL for the use case an EU AI Act (organization) row's work was copied from
 * on upgrade (copied_from_project_id, cleared when a user saves the row): the
 * join of that project as `cp`, and its label "<title> (<UC id>)", or NULL.
 *
 * The label names a use case, so the join only matches one the viewer can see
 * (projectVisibilitySql); otherwise, and when no viewer is given, the label is
 * NULL and only copied_from_project_id is returned. The query must bind
 * :organizationId and the returned replacements.
 */
const copiedFromJoinSql = (
  row: string,
  viewer: ProjectViewer | undefined,
): { sql: string; replacements: Record<string, unknown> } => {
  const visibility = viewer
    ? projectVisibilitySql("cp", viewer)
    : { sql: " AND FALSE", replacements: {} };
  return {
    sql: `LEFT JOIN projects cp ON cp.id = ${row}.copied_from_project_id AND cp.organization_id = ${row}.organization_id${visibility.sql}`,
    replacements: visibility.replacements,
  };
};
const COPIED_FROM_USE_CASE_SQL = `CASE WHEN cp.id IS NULL THEN NULL
       WHEN cp.uc_id IS NULL THEN cp.project_title
       ELSE cp.project_title || ' (' || cp.uc_id || ')' END`;
const copiedFromColumnsSql = (row: string) =>
  `${row}.copied_from_project_id AS copied_from_project_id, ${COPIED_FROM_USE_CASE_SQL} AS copied_from_use_case`;

const getSubControlsCalculations = async (
  controlId: number,
  organizationId: number,
  owner?: number,
  approver?: number,
  dueDateFilter?: number,
) => {
  // Build WHERE conditions dynamically
  const conditions: string[] = ["c.organization_id = :organizationId", "c.id = :control_id"];
  const replacements: any = { organizationId, control_id: controlId };

  if (owner !== undefined) {
    conditions.push("c.owner = :owner");
    replacements.owner = owner;
  }

  if (approver !== undefined) {
    conditions.push("c.approver = :approver");
    replacements.approver = approver;
  }

  if (dueDateFilter !== undefined) {
    conditions.push(
      `c.due_date IS NOT NULL AND c.due_date >= CURRENT_DATE AND c.due_date <= CURRENT_DATE + :dueDateFilter * INTERVAL '1 day'`,
    );
    replacements.dueDateFilter = dueDateFilter;
  }

  const whereClause = conditions.join(" AND ");

  const query = `SELECT COUNT(*) AS "numberOfSubcontrols", COUNT(CASE WHEN sc.status = 'Done' THEN 1 END) AS "numberOfDoneSubcontrols" FROM
    controls_eu c JOIN subcontrols_eu sc ON c.organization_id = sc.organization_id AND c.id = sc.control_id WHERE ${whereClause};`;

  const result = (await sequelize.query(query, {
    replacements,
  })) as [{ numberOfSubcontrols: string; numberOfDoneSubcontrols: string }[], number];
  return result[0][0] as {
    numberOfSubcontrols: string;
    numberOfDoneSubcontrols: string;
  };
};

export const getControlByIdForProjectQuery = async (
  controlStructId: number,
  projectFrameworkId: number,
  owner: number | undefined,
  approver: number | undefined,
  dueDateFilter: number | undefined,
  organizationId: number,
  viewer?: ProjectViewer,
): Promise<Partial<ControlEU & ControlStructEUModel> | null> => {
  const controlId = (await sequelize.query(
    `SELECT id FROM controls_eu WHERE organization_id = :organizationId AND control_meta_id = :control_meta_id AND projects_frameworks_id = :projects_frameworks_id`,
    {
      replacements: {
        organizationId,
        control_meta_id: controlStructId,
        projects_frameworks_id: projectFrameworkId,
      },
    },
  )) as [{ id: number }[], number];
  const controls = await getControlByIdQuery(controlId[0][0].id, organizationId, null, viewer);
  const control = controls[0];
  const subControls = await getSubControlsByIdQuery(
    control.id!,
    owner,
    approver,
    dueDateFilter,
    organizationId,
    null,
    viewer,
  );

  (control as any).subControls = [];
  for (let subControl of subControls) {
    (control as any).subControls.push({ ...subControl });
  }
  const subControlsCalculations = await getSubControlsCalculations(
    control.id!,
    organizationId,
    owner,
    approver,
    dueDateFilter,
  );
  (control as any).numberOfSubcontrols = parseInt(subControlsCalculations.numberOfSubcontrols);
  (control as any).numberOfDoneSubcontrols = parseInt(
    subControlsCalculations.numberOfDoneSubcontrols,
  );
  return control;
};

export const getAllTopicsQuery = async (
  _organizationId: number,
  transaction: Transaction | null = null,
) => {
  const topicStruct = await sequelize.query(
    `SELECT * FROM topics_struct_eu ORDER BY order_no, id;`,
    {
      mapToModel: true,
      model: TopicStructEUModel,
      ...(transaction && { transaction }),
    },
  );
  return topicStruct;
};

/**
 * The topics a use case's assessment lists: those with a question still in the
 * EU AI Act. A topic whose questions all moved to EU AI Act (organization) is
 * listed by that framework's assessment instead.
 */
export const getUseCaseAssessmentTopicsQuery = async () => {
  return sequelize.query(
    `SELECT * FROM topics_struct_eu t
      WHERE EXISTS (
        SELECT 1 FROM subtopics_struct_eu st
          JOIN questions_struct_eu q ON q.subtopic_id = st.id
         WHERE st.topic_id = t.id AND ${structItemInEuAiActSql("q")}
      )
      ORDER BY t.order_no, t.id;`,
    { mapToModel: true, model: TopicStructEUModel },
  );
};

export const getAllSubTopicsQuery = async (
  topicId: number,
  _organizationId: number,
  transaction: Transaction | null = null,
) => {
  const subtopicStruct = await sequelize.query(
    `SELECT * FROM subtopics_struct_eu WHERE topic_id = :topic_id ORDER BY order_no, id;`,
    {
      replacements: { topic_id: topicId },
      mapToModel: true,
      model: SubtopicStructEUModel,
      ...(transaction && { transaction }),
    },
  );
  return subtopicStruct;
};

/**
 * All subtopics of several struct topics in one query (shared catalogue, so
 * no organization filter, same as getAllSubTopicsQuery).
 */
export const getSubTopicsByTopicStructIdsQuery = async (
  topicIds: number[],
  transaction: Transaction | null = null,
) => {
  if (topicIds.length === 0) {
    return [];
  }
  const subtopicStruct = await sequelize.query(
    `SELECT * FROM subtopics_struct_eu WHERE topic_id IN (:topicIds) ORDER BY order_no, id;`,
    {
      replacements: { topicIds },
      mapToModel: true,
      model: SubtopicStructEUModel,
      ...(transaction && { transaction }),
    },
  );
  return subtopicStruct;
};

export const getAllQuestionsQuery = async (
  subtopicId: number,
  assessmentId: number,
  organizationId: number,
  transaction: Transaction | null = null,
  viewer?: ProjectViewer,
) => {
  const copiedFrom = copiedFromJoinSql("a", viewer);
  const result = (await sequelize.query(
    `SELECT
      q.id AS question_id,
      q.order_no AS order_no,
      q.question AS question,
      q.hint AS hint,
      q.priority_level AS priority_level,
      q.answer_type AS answer_type,
      q.input_type AS input_type,
      q.evidence_required AS evidence_required,
      q.is_required AS is_required,
      q.subtopic_id AS subtopic_id,
      a.id AS answer_id,
      a.assessment_id AS assessment_id,
      a.answer AS answer,
      a.dropdown_options AS dropdown_options,
      a.status AS status,
      a.created_at AS created_at,
      a.is_demo AS is_demo,
      ${copiedFromColumnsSql("a")}
    FROM questions_struct_eu q JOIN answers_eu a ON q.id = a.question_id
      JOIN assessments s ON s.organization_id = a.organization_id AND s.id = a.assessment_id
      JOIN projects_frameworks pf ON pf.organization_id = s.organization_id AND pf.id = s.projects_frameworks_id
      ${copiedFrom.sql}
      WHERE
      a.organization_id = :organizationId AND q.subtopic_id = :subtopic_id AND a.assessment_id = :assessment_id
        AND ${structItemInFrameworkSql("q", "pf.framework_id")}
      ORDER BY created_at DESC, question_id ASC;`,
    {
      replacements: {
        organizationId,
        subtopic_id: subtopicId,
        assessment_id: assessmentId,
        ...copiedFrom.replacements,
      },
      ...(transaction && { transaction }),
    },
  )) as [Partial<QuestionStructEUModel & AnswerEU & { answer_id: number }>[], number];
  const questionAnswers = result[0];

  // Batch fetch evidence files from file_entity_links
  const answerIds = questionAnswers.map((q) => q.answer_id!).filter(Boolean);
  const evidenceFilesMap = await getEvidenceFilesForEntities(
    organizationId,
    "eu_ai_act",
    "assessment",
    answerIds,
    "evidence",
  );

  for (let questionAnswer of questionAnswers) {
    (questionAnswer as any).risks = [];
    // Attach evidence files from file_entity_links
    (questionAnswer as any).evidence_files = evidenceFilesMap.get(questionAnswer.answer_id!) || [];

    const risks = (await sequelize.query(
      `SELECT projects_risks_id FROM answers_eu__risks WHERE organization_id = :organizationId AND answer_id = :id`,
      {
        replacements: { organizationId, id: questionAnswer.answer_id },
        transaction,
      },
    )) as [{ projects_risks_id: number }[], number];
    for (let risk of risks[0]) {
      (questionAnswer as any).risks.push(risk.projects_risks_id);
    }
  }
  return questionAnswers;
};

/**
 * All question-answers of several struct subtopics of one assessment in three
 * queries (select, evidence files, risks) instead of three per subtopic.
 * Same row shape and ORDER BY created_at DESC, question_id ASC per subtopic
 * as getAllQuestionsQuery.
 */
export const getQuestionsBySubTopicStructIdsQuery = async (
  subtopicIds: number[],
  assessmentId: number,
  organizationId: number,
  transaction: Transaction | null = null,
  viewer?: ProjectViewer,
) => {
  if (subtopicIds.length === 0) {
    return [];
  }
  const copiedFrom = copiedFromJoinSql("a", viewer);
  const result = (await sequelize.query(
    `SELECT
      q.id AS question_id,
      q.order_no AS order_no,
      q.question AS question,
      q.hint AS hint,
      q.priority_level AS priority_level,
      q.answer_type AS answer_type,
      q.input_type AS input_type,
      q.evidence_required AS evidence_required,
      q.is_required AS is_required,
      q.subtopic_id AS subtopic_id,
      a.id AS answer_id,
      a.assessment_id AS assessment_id,
      a.answer AS answer,
      a.dropdown_options AS dropdown_options,
      a.status AS status,
      a.created_at AS created_at,
      a.is_demo AS is_demo,
      ${copiedFromColumnsSql("a")}
    FROM questions_struct_eu q JOIN answers_eu a ON q.id = a.question_id
      JOIN assessments s ON s.organization_id = a.organization_id AND s.id = a.assessment_id
      JOIN projects_frameworks pf ON pf.organization_id = s.organization_id AND pf.id = s.projects_frameworks_id
      ${copiedFrom.sql}
      WHERE
      a.organization_id = :organizationId AND q.subtopic_id IN (:subtopicIds) AND a.assessment_id = :assessment_id
        AND ${structItemInFrameworkSql("q", "pf.framework_id")}
      ORDER BY created_at DESC, question_id ASC;`,
    {
      replacements: {
        organizationId,
        subtopicIds,
        assessment_id: assessmentId,
        ...copiedFrom.replacements,
      },
      ...(transaction && { transaction }),
    },
  )) as [Partial<QuestionStructEUModel & AnswerEU & { answer_id: number }>[], number];
  const questionAnswers = result[0];

  // Batch fetch evidence files from file_entity_links
  const answerIds = questionAnswers.map((q) => q.answer_id!).filter(Boolean);
  const evidenceFilesMap = await getEvidenceFilesForEntities(
    organizationId,
    "eu_ai_act",
    "assessment",
    answerIds,
    "evidence",
  );

  // Batch fetch linked risks for all answers
  const riskRows = (
    answerIds.length > 0
      ? await sequelize.query(
          `SELECT answer_id, projects_risks_id FROM answers_eu__risks WHERE organization_id = :organizationId AND answer_id IN (:answerIds)`,
          {
            replacements: { organizationId, answerIds },
            type: QueryTypes.SELECT,
            ...(transaction && { transaction }),
          },
        )
      : []
  ) as { answer_id: number; projects_risks_id: number }[];
  const risksByAnswer = new Map<number, number[]>();
  for (const risk of riskRows) {
    const bucket = risksByAnswer.get(risk.answer_id);
    if (bucket) {
      bucket.push(risk.projects_risks_id);
    } else {
      risksByAnswer.set(risk.answer_id, [risk.projects_risks_id]);
    }
  }

  for (let questionAnswer of questionAnswers) {
    (questionAnswer as any).risks = risksByAnswer.get(questionAnswer.answer_id!) || [];
    // Attach evidence files from file_entity_links
    (questionAnswer as any).evidence_files = evidenceFilesMap.get(questionAnswer.answer_id!) || [];
  }
  return questionAnswers;
};

/**
 * The topic -> subtopic -> question tree of one assessment. A subtopic with no
 * question in the assessment's framework, and a topic left with no subtopic,
 * are left out: a use case's EU AI Act no longer has the questions moved to EU
 * AI Act (organization), whose assessment has only those.
 */
export const getAssessmentsEUByIdQuery = async (
  assessmentId: number,
  organizationId: number,
  transaction: Transaction | null = null,
  viewer?: ProjectViewer,
) => {
  const topicStruct = await getAllTopicsQuery(organizationId, transaction);
  const subtopicStruct = await getSubTopicsByTopicStructIdsQuery(
    topicStruct.map((t) => t.id!),
    transaction,
  );
  const questionAnswers = await getQuestionsBySubTopicStructIdsQuery(
    subtopicStruct.map((st) => st.id!),
    assessmentId,
    organizationId,
    transaction,
    viewer,
  );

  const questionsBySubTopic = new Map<number, typeof questionAnswers>();
  for (const question of questionAnswers) {
    const bucket = questionsBySubTopic.get(question.subtopic_id!);
    if (bucket) {
      bucket.push({ ...question });
    } else {
      questionsBySubTopic.set(question.subtopic_id!, [{ ...question }]);
    }
  }

  const subTopicsByTopic = new Map<number, typeof subtopicStruct>();
  for (const subtopic of subtopicStruct) {
    const questions = questionsBySubTopic.get(subtopic.id!) ?? [];
    if (questions.length === 0) continue;
    (subtopic.dataValues as any).questions = questions;
    const bucket = subTopicsByTopic.get(subtopic.topic_id!);
    if (bucket) {
      bucket.push(subtopic);
    } else {
      subTopicsByTopic.set(subtopic.topic_id!, [subtopic]);
    }
  }

  for (let topic of topicStruct) {
    (topic.dataValues as any).subTopics = subTopicsByTopic.get(topic.id!) ?? [];
  }
  return topicStruct.filter((topic) => (topic.dataValues as any).subTopics.length > 0);
};

/**
 * The control categories holding a control of a framework: the EU AI Act by
 * default, where a category whose controls all moved to EU AI Act
 * (organization) is left out. Null lists every category, for a caller that
 * narrows them to one project framework itself (getVisibleEuCategoryIdsForProject).
 */
export const getAllControlCategoriesQuery = async (
  _organizationId: number,
  transaction: Transaction | null = null,
  frameworkId: number | null = EU_AI_ACT_FRAMEWORK_ID,
) => {
  const controlCategoriesStruct = await sequelize.query(
    `SELECT * FROM controlcategories_struct_eu cc
      WHERE :frameworkId::int IS NULL OR EXISTS (
        SELECT 1 FROM controls_struct_eu cs
         WHERE cs.control_category_id = cc.id AND ${structItemInFrameworkSql("cs", ":frameworkId")}
      )
      ORDER BY cc.order_no, cc.id;`,
    {
      replacements: { frameworkId },
      mapToModel: true,
      model: ControlCategoryStructEUModel,
      ...(transaction && { transaction }),
    },
  );
  return controlCategoriesStruct;
};

export const getControlStructByControlCategoryIdQuery = async (controlCategoryId: number) => {
  const controlsStruct = await sequelize.query(
    `SELECT * FROM controls_struct_eu cs
      WHERE cs.control_category_id = :control_category_id AND ${structItemInEuAiActSql("cs")};`,
    {
      replacements: { control_category_id: controlCategoryId },
      mapToModel: true,
      model: ControlStructEUModel,
    },
  );
  return controlsStruct;
};

/**
 * Subcontrol counts for many controls in one GROUP BY query instead of one
 * query per control. Controls with no subcontrols are absent from the result;
 * callers treat them as zero, matching the old per-control COUNT(*) = 0 row.
 */
const getSubControlsCalculationsByControlIds = async (
  controlIds: number[],
  organizationId: number,
  owner?: number,
  approver?: number,
  dueDateFilter?: number,
): Promise<Map<number, { numberOfSubcontrols: number; numberOfDoneSubcontrols: number }>> => {
  const counts = new Map<
    number,
    { numberOfSubcontrols: number; numberOfDoneSubcontrols: number }
  >();
  if (controlIds.length === 0) return counts;

  const conditions: string[] = ["c.organization_id = :organizationId", "c.id IN (:controlIds)"];
  const replacements: any = { organizationId, controlIds };

  if (owner !== undefined) {
    conditions.push("c.owner = :owner");
    replacements.owner = owner;
  }

  if (approver !== undefined) {
    conditions.push("c.approver = :approver");
    replacements.approver = approver;
  }

  if (dueDateFilter !== undefined) {
    conditions.push(
      `c.due_date IS NOT NULL AND c.due_date >= CURRENT_DATE AND c.due_date <= CURRENT_DATE + :dueDateFilter * INTERVAL '1 day'`,
    );
    replacements.dueDateFilter = dueDateFilter;
  }

  const rows = (await sequelize.query(
    `SELECT c.id AS control_id, COUNT(sc.id)::int AS "numberOfSubcontrols", COUNT(CASE WHEN sc.status = 'Done' THEN 1 END)::int AS "numberOfDoneSubcontrols" FROM
      controls_eu c JOIN subcontrols_eu sc ON c.organization_id = sc.organization_id AND c.id = sc.control_id
      WHERE ${conditions.join(" AND ")}
      GROUP BY c.id;`,
    {
      replacements,
      type: QueryTypes.SELECT,
    },
  )) as { control_id: number; numberOfSubcontrols: number; numberOfDoneSubcontrols: number }[];
  for (const row of rows) {
    counts.set(Number(row.control_id), {
      numberOfSubcontrols: row.numberOfSubcontrols,
      numberOfDoneSubcontrols: row.numberOfDoneSubcontrols,
    });
  }
  return counts;
};

export const getControlStructByControlCategoryIdForAProjectQuery = async (
  controlCategoryId: number,
  projectFrameworkId: number,
  owner: number | undefined,
  approver: number | undefined,
  dueDateFilter: number | undefined,
  organizationId: number,
  viewer?: ProjectViewer,
) => {
  const copiedFrom = copiedFromJoinSql("c", viewer);
  const controlsStruct = (await sequelize.query(
    `SELECT cs.*, c.id AS control_id, c.owner, c.status, ${copiedFromColumnsSql("c")}
      FROM controls_struct_eu cs JOIN controls_eu c ON cs.id = c.control_meta_id
      JOIN projects_frameworks pf ON pf.organization_id = c.organization_id AND pf.id = c.projects_frameworks_id
      ${copiedFrom.sql}
      WHERE c.organization_id = :organizationId AND cs.control_category_id = :control_category_id AND c.projects_frameworks_id = :projects_frameworks_id
        AND ${structItemInFrameworkSql("cs", "pf.framework_id")}
      ORDER BY cs.order_no, cs.id;`,
    {
      replacements: {
        organizationId,
        control_category_id: controlCategoryId,
        projects_frameworks_id: projectFrameworkId,
        ...copiedFrom.replacements,
      },
    },
  )) as [Partial<ControlStructEUModel & ControlEUModel & { control_id: number }>[], number];
  const calcByControlId = await getSubControlsCalculationsByControlIds(
    controlsStruct[0].map((c) => c.control_id!).filter(Boolean),
    organizationId,
    owner,
    approver,
    dueDateFilter,
  );
  for (let control of controlsStruct[0]) {
    const calc = calcByControlId.get(control.control_id!) ?? {
      numberOfSubcontrols: 0,
      numberOfDoneSubcontrols: 0,
    };
    (control as any).numberOfSubcontrols = calc.numberOfSubcontrols;
    (control as any).numberOfDoneSubcontrols = calc.numberOfDoneSubcontrols;
  }
  return controlsStruct[0].filter((control) => (control as any).numberOfSubcontrols > 0);
};

export const getControlByIdQuery = async (
  controlId: number,
  organizationId: number,
  transaction: Transaction | null = null,
  viewer?: ProjectViewer,
) => {
  const copiedFrom = copiedFromJoinSql("c", viewer);
  const result = (await sequelize.query(
    `SELECT
      cs.title AS title,
      cs.description AS description,
      cs.order_no AS order_no,
      cs.control_category_id AS control_category_id,
      c.id AS id,
      c.status AS status,
      c.approver AS approver,
      c.risk_review AS risk_review,
      c.owner AS owner,
      c.reviewer AS reviewer,
      c.due_date AS due_date,
      c.implementation_details AS implementation_details,
      c.created_at AS created_at,
      ${copiedFromColumnsSql("c")}
    FROM controls_eu c JOIN controls_struct_eu cs ON c.control_meta_id = cs.id
      ${copiedFrom.sql}
    WHERE c.organization_id = :organizationId AND c.id = :control_id
    ORDER BY created_at DESC, id ASC;`,
    {
      replacements: { organizationId, control_id: controlId, ...copiedFrom.replacements },
      ...(transaction && { transaction }),
    },
  )) as [Partial<ControlEUModel & ControlStructEUModel>[], number];
  const control = result[0];
  return control;
};

export const getSubControlsByIdQuery = async (
  subControlId: number,
  owner: number | undefined,
  approver: number | undefined,
  dueDateFilter: number | undefined,
  organizationId: number,
  transaction: Transaction | null = null,
  viewer?: ProjectViewer,
) => {
  const conditions: string[] = [
    "sc.organization_id = :organizationId",
    "sc.control_id = :control_id",
  ];
  const replacements: any = { organizationId, control_id: subControlId };

  const filterFields: { key: "owner" | "approver"; value: number | undefined }[] = [
    { key: "owner", value: owner },
    { key: "approver", value: approver },
  ];
  for (const { key, value } of filterFields) {
    if (value !== undefined) {
      conditions.push(`c.${key} = :${key}`);
      replacements[key] = value;
    }
  }

  if (dueDateFilter !== undefined) {
    conditions.push(
      `c.due_date IS NOT NULL AND c.due_date >= CURRENT_DATE AND c.due_date <= CURRENT_DATE + :dueDateFilter * INTERVAL '1 day'`,
    );
    replacements.dueDateFilter = dueDateFilter;
  }

  const whereClause = conditions.join(" AND ");
  const copiedFrom = copiedFromJoinSql("sc", viewer);

  const subControls = (await sequelize.query(
    `SELECT
      scs.title AS title,
      scs.description AS description,
      scs.order_no AS order_no,
      sc.id AS id,
      sc.status AS status,
      sc.approver AS approver,
      sc.risk_review AS risk_review,
      sc.owner AS owner,
      sc.reviewer AS reviewer,
      sc.due_date AS due_date,
      sc.implementation_details AS implementation_details,
      sc.control_id AS control_id,
      sc.is_demo AS is_demo,
      sc.evidence_description AS evidence_description,
      sc.feedback_description AS feedback_description,
      sc.created_at AS created_at,
      ${copiedFromColumnsSql("sc")}
    FROM subcontrols_eu sc
      JOIN subcontrols_struct_eu scs ON sc.subcontrol_meta_id = scs.id
      JOIN controls_eu c ON c.id = sc.control_id AND c.organization_id = sc.organization_id
      ${copiedFrom.sql}
    WHERE ${whereClause}
    ORDER BY created_at DESC, id ASC;`,
    {
      replacements: { ...replacements, ...copiedFrom.replacements },
      ...(transaction && { transaction }),
    },
  )) as [Partial<SubcontrolEUModel | ControlStructEUModel>[], number];

  // Batch fetch evidence and feedback files from file_entity_links
  const subcontrolIds = subControls[0].map((sc) => sc.id!).filter(Boolean);
  const evidenceFilesMap = await getEvidenceFilesForEntities(
    organizationId,
    "eu_ai_act",
    "subcontrol",
    subcontrolIds,
    "evidence",
  );
  const feedbackFilesMap = await getEvidenceFilesForEntities(
    organizationId,
    "eu_ai_act",
    "subcontrol",
    subcontrolIds,
    "feedback",
  );

  // Load risks for each subcontrol
  for (let subControl of subControls[0]) {
    (subControl as any).risks = [];
    // Attach evidence and feedback files from file_entity_links
    (subControl as any).evidence_files = evidenceFilesMap.get(subControl.id!) || [];
    (subControl as any).feedback_files = feedbackFilesMap.get(subControl.id!) || [];

    const risks = (await sequelize.query(
      `SELECT projects_risks_id FROM subcontrols_eu__risks WHERE organization_id = :organizationId AND subcontrol_id = :id`,
      {
        replacements: { organizationId, id: subControl.id },
        ...(transaction && { transaction }),
      },
    )) as [{ projects_risks_id: number }[], number];
    for (let risk of risks[0]) {
      (subControl as any).risks.push(risk.projects_risks_id);
    }
  }

  return subControls[0];
};

/**
 * Batched getControlByIdQuery: the same rows for many controls in one query.
 */
export const getControlsEUByIdsQuery = async (
  controlIds: number[],
  organizationId: number,
  transaction: Transaction | null = null,
  viewer?: ProjectViewer,
) => {
  if (controlIds.length === 0) {
    return [];
  }
  const copiedFrom = copiedFromJoinSql("c", viewer);
  const result = (await sequelize.query(
    `SELECT
      cs.title AS title,
      cs.description AS description,
      cs.order_no AS order_no,
      cs.control_category_id AS control_category_id,
      c.id AS id,
      c.status AS status,
      c.approver AS approver,
      c.risk_review AS risk_review,
      c.owner AS owner,
      c.reviewer AS reviewer,
      c.due_date AS due_date,
      c.implementation_details AS implementation_details,
      c.created_at AS created_at,
      ${copiedFromColumnsSql("c")}
    FROM controls_eu c JOIN controls_struct_eu cs ON c.control_meta_id = cs.id
      ${copiedFrom.sql}
    WHERE c.organization_id = :organizationId AND c.id IN (:controlIds)
    ORDER BY created_at DESC, id ASC;`,
    {
      replacements: { organizationId, controlIds, ...copiedFrom.replacements },
      ...(transaction && { transaction }),
    },
  )) as [Partial<ControlEUModel & ControlStructEUModel>[], number];
  return result[0];
};

/**
 * Batched getSubControlsByIdQuery: the same rows for many controls in four
 * queries (select, evidence files, feedback files, risks) instead of 3 + one
 * per subcontrol.
 */
export const getSubControlsByControlIdsQuery = async (
  controlIds: number[],
  owner: number | undefined,
  approver: number | undefined,
  dueDateFilter: number | undefined,
  organizationId: number,
  transaction: Transaction | null = null,
  viewer?: ProjectViewer,
) => {
  if (controlIds.length === 0) {
    return [];
  }
  const conditions: string[] = [
    "sc.organization_id = :organizationId",
    "sc.control_id IN (:controlIds)",
  ];
  const replacements: any = { organizationId, controlIds };

  const filterFields: { key: "owner" | "approver"; value: number | undefined }[] = [
    { key: "owner", value: owner },
    { key: "approver", value: approver },
  ];
  for (const { key, value } of filterFields) {
    if (value !== undefined) {
      conditions.push(`c.${key} = :${key}`);
      replacements[key] = value;
    }
  }

  if (dueDateFilter !== undefined) {
    conditions.push(
      `c.due_date IS NOT NULL AND c.due_date >= CURRENT_DATE AND c.due_date <= CURRENT_DATE + :dueDateFilter * INTERVAL '1 day'`,
    );
    replacements.dueDateFilter = dueDateFilter;
  }

  const whereClause = conditions.join(" AND ");
  const copiedFrom = copiedFromJoinSql("sc", viewer);

  const subControls = (await sequelize.query(
    `SELECT
      scs.title AS title,
      scs.description AS description,
      scs.order_no AS order_no,
      sc.id AS id,
      sc.status AS status,
      sc.approver AS approver,
      sc.risk_review AS risk_review,
      sc.owner AS owner,
      sc.reviewer AS reviewer,
      sc.due_date AS due_date,
      sc.implementation_details AS implementation_details,
      sc.control_id AS control_id,
      sc.is_demo AS is_demo,
      sc.evidence_description AS evidence_description,
      sc.feedback_description AS feedback_description,
      sc.created_at AS created_at,
      ${copiedFromColumnsSql("sc")}
    FROM subcontrols_eu sc
      JOIN subcontrols_struct_eu scs ON sc.subcontrol_meta_id = scs.id
      JOIN controls_eu c ON c.id = sc.control_id AND c.organization_id = sc.organization_id
      ${copiedFrom.sql}
    WHERE ${whereClause}
    ORDER BY created_at DESC, id ASC;`,
    {
      replacements: { ...replacements, ...copiedFrom.replacements },
      ...(transaction && { transaction }),
    },
  )) as [Partial<SubcontrolEUModel | ControlStructEUModel>[], number];

  // Batch fetch evidence and feedback files from file_entity_links
  const subcontrolIds = subControls[0].map((sc) => sc.id!).filter(Boolean);
  const evidenceFilesMap = await getEvidenceFilesForEntities(
    organizationId,
    "eu_ai_act",
    "subcontrol",
    subcontrolIds,
    "evidence",
  );
  const feedbackFilesMap = await getEvidenceFilesForEntities(
    organizationId,
    "eu_ai_act",
    "subcontrol",
    subcontrolIds,
    "feedback",
  );

  // Batch fetch linked risks for all subcontrols
  const riskRows = (
    subcontrolIds.length > 0
      ? await sequelize.query(
          `SELECT subcontrol_id, projects_risks_id FROM subcontrols_eu__risks WHERE organization_id = :organizationId AND subcontrol_id IN (:subcontrolIds)`,
          {
            replacements: { organizationId, subcontrolIds },
            type: QueryTypes.SELECT,
            ...(transaction && { transaction }),
          },
        )
      : []
  ) as { subcontrol_id: number; projects_risks_id: number }[];
  const risksBySubControl = new Map<number, number[]>();
  for (const risk of riskRows) {
    const bucket = risksBySubControl.get(risk.subcontrol_id);
    if (bucket) {
      bucket.push(risk.projects_risks_id);
    } else {
      risksBySubControl.set(risk.subcontrol_id, [risk.projects_risks_id]);
    }
  }

  for (let subControl of subControls[0]) {
    (subControl as any).risks = risksBySubControl.get(subControl.id!) || [];
    // Attach evidence and feedback files from file_entity_links
    (subControl as any).evidence_files = evidenceFilesMap.get(subControl.id!) || [];
    (subControl as any).feedback_files = feedbackFilesMap.get(subControl.id!) || [];
  }

  return subControls[0];
};
export const getCompliancesEUByIdQuery = async (
  controlIds: number[],
  organizationId: number,
  transaction: Transaction | null = null,
  viewer?: ProjectViewer,
) => {
  // The controls may be of either framework, so every category is listed.
  const controlCategoriesStruct = await getAllControlCategoriesQuery(
    organizationId,
    transaction,
    null,
  );
  let controlCategoryIdIndexMap = new Map();
  for (let [i, controlCategory] of controlCategoriesStruct.entries()) {
    (controlCategory.dataValues as any).controls = [];
    controlCategoryIdIndexMap.set(controlCategory.id, i);
  }

  // Batched reads: one controls query, one subcontrols query (+ 3 batched
  // file/risk queries inside) instead of per-control loops.
  const controls = await getControlsEUByIdsQuery(controlIds, organizationId, transaction, viewer);
  const controlsById = new Map(controls.map((c) => [c.id!, c]));
  const subControls = await getSubControlsByControlIdsQuery(
    controlIds,
    undefined,
    undefined,
    undefined,
    organizationId,
    transaction,
    viewer,
  );
  const subControlsByControlId = new Map<number, typeof subControls>();
  for (let subControl of subControls) {
    const bucket = subControlsByControlId.get((subControl as any).control_id!);
    if (bucket) {
      bucket.push({ ...subControl });
    } else {
      subControlsByControlId.set((subControl as any).control_id!, [{ ...subControl }]);
    }
  }

  // Iterate the requested ids in input order, as the per-id loop did
  for (let controlId of controlIds) {
    const control = controlsById.get(controlId);
    if (!control) continue;
    (control as any).subControls = subControlsByControlId.get(control.id!) ?? [];
    (controlCategoriesStruct as any)[
      controlCategoryIdIndexMap.get(control.control_category_id)
    ].dataValues.controls.push(control);
  }
  return controlCategoriesStruct;
};

export const getAssessmentsEUByProjectIdQuery = async (
  projectFrameworkId: number,
  organizationId: number,
  viewer?: ProjectViewer,
) => {
  const assessmentId = (await sequelize.query(
    `SELECT id FROM assessments WHERE organization_id = :organizationId AND projects_frameworks_id = :projects_frameworks_id`,
    {
      replacements: { organizationId, projects_frameworks_id: projectFrameworkId },
    },
  )) as [{ id: number }[], number];
  const assessments = await getAssessmentsEUByIdQuery(
    assessmentId[0][0].id,
    organizationId,
    null,
    viewer,
  );
  return assessments;
};

/**
 * Resolve which EU AI Act category ids are visible to a project framework:
 * the categories holding a control of its framework. For the EU AI Act on a
 * use case they are further narrowed by the use case's `high_risk_roles` +
 * `ai_risk_classification`; EU AI Act (organization) holds obligations of the
 * whole organization, so all of its categories show.
 *
 * Rules for the EU AI Act:
 *   - Categories tagged `General Risk` always show (horizontal obligations
 *     like Art 4 AI literacy that apply regardless of risk level).
 *   - Categories matching the project's tier show. Role is additionally
 *     required to match when the selected tier is `High risk` or `GPAI`
 *     (those are the only tiers where provider/deployer obligations diverge):
 *     a role-filtered category matches when its role is any of the project's
 *     roles, and a project with no roles matches none.
 *   - For Prohibited / Limited risk / Minimal risk, role is ignored — both
 *     providers and deployers see the same list.
 */
export const getVisibleEuCategoryIdsForProject = async (
  projectFrameworkId: number,
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<number[]> => {
  const [[project]] = (await sequelize.query(
    `SELECT p.high_risk_roles AS roles, p.ai_risk_classification AS tier, pf.framework_id
     FROM projects p
     JOIN projects_frameworks pf ON pf.project_id = p.id
       AND pf.organization_id = p.organization_id
     WHERE pf.id = :projectFrameworkId
       AND pf.organization_id = :organizationId
     LIMIT 1;`,
    {
      replacements: { projectFrameworkId, organizationId },
      ...(transaction ? { transaction } : {}),
    },
  )) as [{ roles: string[] | null; tier: string; framework_id: number }[], number];

  // No row means the pairing does not exist. Nothing is visible, which is what
  // every caller already does with an empty list: countSubControlsEUByProjectId
  // reports zeros, getComplianceReportQuery and getComplianceEUByProjectIdQuery
  // return nothing, readiness skips the pairing, getAllControlCategories
  // filters to none. Dereferencing instead threw "Cannot read properties of
  // undefined (reading 'tier')" and failed whole report runs.
  if (!project) return [];

  const ROLE_FILTERED_TIERS = new Set(["High risk", "GPAI"]);
  const applyRoleFilter = ROLE_FILTERED_TIERS.has(project.tier);
  // ANY('{}'::text[]) matches nothing: a use case with no role sees no
  // role-filtered category, as a null role did.
  const roles = highRiskRolesArraySql(project.roles, "roles");

  const [rows] = (await sequelize.query(
    `SELECT cc.id
     FROM controlcategories_struct_eu cc
     JOIN frameworks f ON f.id = cc.framework_id
     WHERE f.name = 'EU AI Act'
       AND EXISTS (
         SELECT 1 FROM controls_struct_eu cs
         WHERE cs.control_category_id = cc.id AND ${structItemInFrameworkSql("cs", ":frameworkId")}
       )
       AND (
         :frameworkId <> ${EU_AI_ACT_FRAMEWORK_ID}
         OR EXISTS (
           SELECT 1 FROM controlcategories_struct_eu__risk_tiers cct
           JOIN eu_act_risk_tiers rt ON rt.id = cct.risk_tier_id
           WHERE cct.control_category_id = cc.id
             AND rt.name = 'General Risk'
         )
         OR (
           EXISTS (
             SELECT 1 FROM controlcategories_struct_eu__risk_tiers cct
             JOIN eu_act_risk_tiers rt ON rt.id = cct.risk_tier_id
             WHERE cct.control_category_id = cc.id
               AND rt.name = :tier
           )
           AND (
             :applyRoleFilter = FALSE
             OR EXISTS (
               SELECT 1 FROM controlcategories_struct_eu__roles ccr
               JOIN eu_act_roles r ON r.id = ccr.role_id
               WHERE ccr.control_category_id = cc.id
                 AND r.name = ANY(${roles.sql})
             )
           )
         )
       );`,
    {
      replacements: {
        frameworkId: project.framework_id,
        tier: project.tier,
        applyRoleFilter,
        ...roles.replacements,
      },
      ...(transaction ? { transaction } : {}),
    },
  )) as [{ id: number }[], number];

  return rows.map((r) => r.id);
};

export const getComplianceEUByProjectIdQuery = async (
  projectFrameworkId: number,
  organizationId: number,
  viewer?: ProjectViewer,
) => {
  const controlIds = (await sequelize.query(
    `SELECT c.id FROM controls_eu c
       JOIN controls_struct_eu cs ON cs.id = c.control_meta_id
       JOIN projects_frameworks pf ON pf.organization_id = c.organization_id AND pf.id = c.projects_frameworks_id
      WHERE c.organization_id = :organizationId AND c.projects_frameworks_id = :projects_frameworks_id
        AND ${structItemInFrameworkSql("cs", "pf.framework_id")}
      ORDER BY cs.order_no, c.id`,
    {
      replacements: { organizationId, projects_frameworks_id: projectFrameworkId },
    },
  )) as [{ id: number }[], number];

  const compliances = await getCompliancesEUByIdQuery(
    controlIds[0].map((c) => c.id),
    organizationId,
    null,
    viewer,
  );

  const visibleIds = await getVisibleEuCategoryIdsForProject(projectFrameworkId, organizationId);
  const allowed = new Set(visibleIds);
  return (compliances as any[]).filter((cc) => allowed.has(cc.id));
};

export const createNewAssessmentEUQuery = async (
  assessment: AssessmentEU,
  enable_ai_data_insertion: boolean,
  organizationId: number,
  transaction: Transaction,
  is_mock_data: boolean,
  frameworkId: number = EU_AI_ACT_FRAMEWORK_ID,
): Promise<object> => {
  const projectFrameworkId = (await sequelize.query(
    `SELECT id FROM projects_frameworks WHERE organization_id = :organizationId AND project_id = :project_id AND framework_id = :frameworkId`,
    {
      replacements: { organizationId, project_id: assessment.project_id, frameworkId },
      transaction,
    },
  )) as [{ id: number }[], number];
  // Resolved once from the project and applied to every row this seed writes,
  // so a framework added to a demo project is tagged as demo throughout.
  const isDemo = await findIsDemo("projects", assessment.project_id, organizationId, transaction);
  const result = await sequelize.query(
    `INSERT INTO assessments (organization_id, projects_frameworks_id, is_demo) VALUES (:organizationId, :projects_frameworks_id, :is_demo) RETURNING *`,
    {
      replacements: {
        organizationId,
        projects_frameworks_id: projectFrameworkId[0][0].id,
        is_demo: isDemo,
      },
      mapToModel: true,
      model: AssessmentEUModel,
      transaction,
    },
  );
  await createNewAnswersEUQuery(
    result[0].id!,
    enable_ai_data_insertion,
    organizationId,
    transaction,
    is_mock_data,
    isDemo,
    frameworkId,
  );
  const assessments = await getAssessmentsEUByIdQuery(result[0].id!, organizationId, transaction);
  return { ...result[0].dataValues, topics: assessments };
};

export const createNewAnswersEUQuery = async (
  assessmentId: number,
  enable_ai_data_insertion: boolean,
  organizationId: number,
  transaction: Transaction,
  is_mock_data: boolean,
  isDemo: boolean,
  frameworkId: number = EU_AI_ACT_FRAMEWORK_ID,
) => {
  let demoAnswers: string[] = [];
  if (enable_ai_data_insertion) demoAnswers = getDemoAnswers();
  // The questions of this framework: EU AI Act (organization) answers the ones
  // moved to it, once per organization, and a use case's EU AI Act the rest.
  const questions = await sequelize.query(
    `SELECT * FROM questions_struct_eu q WHERE ${structItemInFrameworkSql("q", ":frameworkId")} ORDER BY q.id;`,
    {
      replacements: { frameworkId },
      mapToModel: true,
      model: QuestionStructEUModel,
      transaction,
    },
  );
  let createdAnswers: (AnswerEUModel | QuestionStructEUModel)[] = [];
  let ctr = 0;
  for (let question of questions) {
    const result = await sequelize.query(
      `INSERT INTO answers_eu(organization_id, assessment_id, question_id, answer, status, is_demo) VALUES (
        :organizationId, :assessment_id, :question_id, :answer, :status, :is_demo
      ) RETURNING *;`,
      {
        replacements: {
          organizationId,
          assessment_id: assessmentId,
          question_id: question.id!,
          answer: enable_ai_data_insertion ? demoAnswers[ctr] : null,
          // Walk the statuses in order so the demo covers every status and looks
          // the same on every seed; a real project starts at "Not started".
          status: is_mock_data ? STATUSES_ANSWERS[ctr % STATUSES_ANSWERS.length] : "Not started",
          is_demo: isDemo,
        },
        mapToModel: true,
        model: AnswerEUModel,
        transaction,
      },
    );
    createdAnswers = createdAnswers.concat(Object.assign({}, result[0], question));
    ctr++;
  }
  if (enable_ai_data_insertion) {
    logStructured(
      "successful",
      `assessment ${assessmentId}: seeded ${createdAnswers.length} answers, ${demoAnswers.filter(Boolean).length} of ${questions.length} questions had demo answers`,
      "createNewAnswersEUQuery",
      "eu.utils.ts",
    );
  }
  return createdAnswers;
};

export const createNewControlsQuery = async (
  projectId: number,
  enable_ai_data_insertion: boolean,
  organizationId: number,
  transaction: Transaction,
  is_mock_data: boolean,
  frameworkId: number = EU_AI_ACT_FRAMEWORK_ID,
) => {
  let demoControls: any[] = [];
  if (enable_ai_data_insertion) demoControls = getDemoControls();

  // ORDER BY id is load-bearing: demoControls is a flat array built by walking
  // ControlCategories in file order, and each struct row is paired with it by
  // position. Without an explicit order Postgres returns heap order, which
  // diverges from id order as soon as a struct row has been rewritten by a
  // later migration — every demo text then lands on the wrong control.
  // The controls of this framework: EU AI Act (organization) assesses the ones
  // moved to it, once per organization, and a use case's EU AI Act the rest.
  const controlsStruct = await sequelize.query(
    `SELECT * FROM controls_struct_eu cs WHERE ${structItemInFrameworkSql("cs", ":frameworkId")} ORDER BY cs.id;`,
    {
      replacements: { frameworkId },
      mapToModel: true,
      model: ControlStructEUModel,
      transaction,
    },
  );
  if (enable_ai_data_insertion && demoControls.length !== controlsStruct.length) {
    logStructured(
      "error",
      `demo control count mismatch: ${demoControls.length} in ControlCategories vs ${controlsStruct.length} rows in controls_struct_eu`,
      "createNewControlsQuery",
      "eu.utils.ts",
    );
  }
  // The project framework, its owner and its is_demo flag are the same for every
  // control, so they are resolved once rather than per row.
  const projectFramework = (await sequelize.query(
    `SELECT pf.id, p.owner, p.is_demo FROM projects_frameworks pf
       JOIN projects p ON p.id = pf.project_id
      WHERE pf.organization_id = :organizationId AND pf.project_id = :project_id AND pf.framework_id = :frameworkId`,
    {
      replacements: { organizationId, project_id: projectId, frameworkId },
      transaction,
    },
  )) as [{ id: number; owner: number | null; is_demo: boolean }[], number];
  const { id: projectFrameworkId, owner: projectOwner, is_demo: isDemo } = projectFramework[0][0];
  let controlIds: number[] = [];
  // Subcontrols continue one walk across the whole framework rather than
  // restarting per control, which would pile most rows onto the first status.
  let subControlStatusOffset = 0;
  for (const [ctr, controlStruct] of controlsStruct.entries()) {
    const result = await sequelize.query(
      `INSERT INTO controls_eu(organization_id, control_meta_id, implementation_details, status, owner, reviewer, approver, due_date, projects_frameworks_id, is_demo) VALUES (
        :organizationId, :control_meta_id, :implementation_details, :status, :owner, :reviewer, :approver, :due_date, :projects_frameworks_id, :is_demo
      ) RETURNING id;`,
      {
        replacements: {
          organizationId,
          control_meta_id: controlStruct.id!,
          implementation_details: enable_ai_data_insertion
            ? (demoControls[ctr]?.implementation_details ?? null)
            : null,
          // Walk the statuses in order so the demo covers every status and looks
          // the same on every seed; a real project starts at "Waiting", the first
          // value of enum_controls_status.
          status: is_mock_data ? STATUSES_COMPLIANCE[ctr % STATUSES_COMPLIANCE.length] : "Waiting",
          owner: is_mock_data ? projectOwner : null,
          reviewer: is_mock_data ? projectOwner : null,
          approver: is_mock_data ? projectOwner : null,
          due_date: is_mock_data ? demoDueDate(ctr) : null,
          projects_frameworks_id: projectFrameworkId,
          is_demo: isDemo,
        },
        mapToModel: true,
        model: ControlEUModel,
        transaction,
      },
    );
    controlIds.push(result[0].id!);
    const subControls = await createNewSubControlsQuery(
      controlStruct.id!,
      demoControls[ctr]?.subControls || [],
      result[0].id!,
      enable_ai_data_insertion,
      organizationId,
      transaction,
      is_mock_data,
      isDemo,
      projectOwner,
      subControlStatusOffset,
    );
    subControlStatusOffset += subControls.length;
  }
  if (enable_ai_data_insertion) {
    logStructured(
      "successful",
      `project ${projectId}: seeded ${controlIds.length} controls, ${demoControls.filter((c) => c?.implementation_details).length} of ${controlsStruct.length} had demo implementation details`,
      "createNewControlsQuery",
      "eu.utils.ts",
    );
  }
  const compliances = await getCompliancesEUByIdQuery(controlIds, organizationId, transaction);
  return compliances;
};

export const createNewSubControlsQuery = async (
  controlStructId: number,
  demoSubControls: any[],
  controlId: number,
  enable_ai_data_insertion: boolean,
  organizationId: number,
  transaction: Transaction,
  is_mock_data: boolean,
  isDemo: boolean,
  demoOwner: number | null = null,
  statusOffset: number = 0,
) => {
  // Ordered for the same reason as controls_struct_eu above: demoSubControls is
  // matched to these rows by position.
  const subControlMetaIds = await sequelize.query(
    `SELECT id FROM subcontrols_struct_eu WHERE control_id = :control_id ORDER BY id`,
    {
      replacements: { control_id: controlStructId },
      transaction,
    },
  );
  // A count mismatch here means the struct row and the demo entry it was paired
  // with by position are not the same control — i.e. the two arrays have drifted
  // out of alignment and the demo text is landing on the wrong subcontrols.
  if (enable_ai_data_insertion && demoSubControls.length !== subControlMetaIds[0].length) {
    logStructured(
      "error",
      `control_meta ${controlStructId}: ${subControlMetaIds[0].length} subcontrols in subcontrols_struct_eu vs ${demoSubControls.length} in the paired demo control`,
      "createNewSubControlsQuery",
      "eu.utils.ts",
    );
  }
  let ctr = 0;
  let createdSubControls: SubcontrolEUModel[] = [];
  for (let subControl of subControlMetaIds[0] as { id: number }[]) {
    const result = await sequelize.query(
      `INSERT INTO subcontrols_eu(organization_id, control_id, subcontrol_meta_id, implementation_details, evidence_description, feedback_description, status, owner, reviewer, approver, due_date, is_demo) VALUES (
        :organizationId, :control_id, :subcontrol_meta_id, :implementation_details, :evidence_description, :feedback_description, :status, :owner, :reviewer, :approver, :due_date, :is_demo
      ) RETURNING *`,
      {
        replacements: {
          organizationId,
          control_id: controlId,
          subcontrol_meta_id: subControl.id,
          implementation_details: enable_ai_data_insertion
            ? (demoSubControls[ctr]?.implementation_details ?? null)
            : null,
          evidence_description: enable_ai_data_insertion
            ? (demoSubControls[ctr]?.evidence_description ?? null)
            : null,
          feedback_description: enable_ai_data_insertion
            ? (demoSubControls[ctr]?.feedback_description ?? null)
            : null,
          status: is_mock_data
            ? STATUSES_COMPLIANCE[(statusOffset + ctr) % STATUSES_COMPLIANCE.length]
            : "Waiting",
          owner: is_mock_data ? demoOwner : null,
          reviewer: is_mock_data ? demoOwner : null,
          approver: is_mock_data ? demoOwner : null,
          due_date: is_mock_data ? demoDueDate(statusOffset + ctr) : null,
          is_demo: isDemo,
        },
        mapToModel: true,
        model: SubcontrolEUModel,
        transaction,
      },
    );
    createdSubControls = createdSubControls.concat(result);
    ctr++;
  }
  return createdSubControls;
};

export const createEUFrameworkQuery = async (
  projectId: number,
  enable_ai_data_insertion: boolean,
  organizationId: number,
  transaction: Transaction,
  is_mock_data: boolean = false,
  frameworkId: number = EU_AI_ACT_FRAMEWORK_ID,
) => {
  const assessments: object = await createNewAssessmentEUQuery(
    { project_id: projectId },
    enable_ai_data_insertion,
    organizationId,
    transaction,
    is_mock_data,
    frameworkId,
  );
  const controls = await createNewControlsQuery(
    projectId,
    enable_ai_data_insertion,
    organizationId,
    transaction,
    is_mock_data,
    frameworkId,
  );
  return {
    assessment_tracker: assessments,
    compliance_tracker: controls,
  };
};

export const updateControlEUByIdQuery = async (
  id: number,
  control: Partial<ControlEU>,
  organizationId: number,
  transaction: Transaction,
  changedBy?: number | null,
): Promise<ControlEU> => {
  const updateControl: Partial<Record<keyof ControlEU, any>> & { organizationId?: number } = {};
  const setClause = ["status", "approver", "risk_review", "owner", "reviewer", "due_date"]
    .filter((f) => {
      if (control[f as keyof ControlEU] !== undefined) {
        updateControl[f as keyof ControlEU] = control[f as keyof ControlEU];
        return true;
      }
      return false;
    })
    .map((f) => `${f} = :${f}`)
    .join(", ");
  if (!setClause) {
    return control as ControlEU;
  }

  // Snapshot the tracked fields before the update so the change history can
  // record field-level before/after values (#4977). FOR UPDATE holds the row
  // until commit, so a concurrent save cannot change it in between.
  const beforeRows = (await sequelize.query(
    `SELECT status, approver, risk_review, owner, reviewer, due_date
       FROM controls_eu WHERE organization_id = :organizationId AND id = :id
          FOR UPDATE;`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT, transaction },
  )) as Array<Record<string, unknown>>;
  const before = beforeRows[0] ?? null;

  // A save is the review of work copied from a use case on upgrade.
  const query = `UPDATE controls_eu SET ${setClause}, copied_from_project_id = NULL WHERE organization_id = :organizationId AND id = :id RETURNING *;`;

  updateControl.organizationId = organizationId;
  updateControl.id = id;

  const result = await sequelize.query(query, {
    replacements: updateControl,
    mapToModel: true,
    model: ControlEUModel,
    // type: QueryTypes.UPDATE,
    transaction,
  });
  const controlResult = result[0];

  await recordUpdateChanges(
    "control_eu",
    id,
    before,
    writtenValues(controlResult, updateControl),
    changedBy,
    organizationId,
    transaction,
  );

  return controlResult;
};

export const updateSubcontrolEUByIdQuery = async (
  id: number,
  subcontrol: Partial<SubcontrolEU & { risksDelete?: string; risksMitigated?: string }>,
  evidenceUploadedFiles: {
    id: string;
    fileName: string;
    project_id?: number;
    uploaded_by: number;
    uploaded_time: Date;
  }[] = [],
  feedbackUploadedFiles: {
    id: string;
    fileName: string;
    project_id?: number;
    uploaded_by: number;
    uploaded_time: Date;
  }[] = [],
  deletedFiles: number[] = [],
  organizationId: number,
  transaction: Transaction,
  changedBy?: number | null,
): Promise<SubcontrolEU> => {
  // Build update for non-file fields only (files are managed via file_entity_links)
  const updateSubControl: Partial<Record<keyof SubcontrolEU, any>> & { organizationId?: number } =
    {};
  const setClause = [
    "status",
    "implementation_details",
    "evidence_description",
    "feedback_description",
  ]
    .filter((f) => {
      if (subcontrol[f as keyof SubcontrolEU] !== undefined) {
        updateSubControl[f as keyof SubcontrolEU] = subcontrol[f as keyof SubcontrolEU];
        return true;
      }
      return false;
    })
    .map((f) => `${f} = :${f}`)
    .join(", ");

  let subcontrolResult: any;

  if (setClause.length === 0) {
    // No fields to update, but we still need to handle file operations.
    // Fetch the current subcontrol; the save still reviews work copied from a
    // use case on upgrade.
    const existing = await sequelize.query(
      `UPDATE subcontrols_eu SET copied_from_project_id = NULL
        WHERE organization_id = :organizationId AND id = :id RETURNING *`,
      {
        replacements: { organizationId, id },
        mapToModel: true,
        model: SubcontrolEUModel,
        transaction,
      },
    );
    subcontrolResult = existing[0];
  } else {
    // Snapshot the tracked fields before the update so the change history can
    // record field-level before/after values (#4977). FOR UPDATE holds the row
    // until commit, so a concurrent save cannot change it in between.
    const beforeRows = (await sequelize.query(
      `SELECT status, implementation_details, evidence_description, feedback_description
         FROM subcontrols_eu WHERE organization_id = :organizationId AND id = :id
          FOR UPDATE;`,
      { replacements: { organizationId, id }, type: QueryTypes.SELECT, transaction },
    )) as Array<Record<string, unknown>>;
    const before = beforeRows[0] ?? null;

    // A save is the review of work copied from a use case on upgrade.
    const query = `UPDATE subcontrols_eu SET ${setClause}, copied_from_project_id = NULL WHERE organization_id = :organizationId AND id = :id RETURNING *;`;

    updateSubControl.organizationId = organizationId;
    updateSubControl.id = id;

    const result = await sequelize.query(query, {
      replacements: updateSubControl,
      mapToModel: true,
      model: SubcontrolEUModel,
      transaction,
    });

    subcontrolResult = result[0] as any;

    await recordUpdateChanges(
      "subcontrol_eu",
      id,
      before,
      writtenValues(subcontrolResult, updateSubControl),
      changedBy,
      organizationId,
      transaction,
    );
  }

  (subcontrolResult as any).risks = [];

  // Create file entity links for new evidence files
  for (const file of evidenceUploadedFiles) {
    await sequelize.query(
      `INSERT INTO file_entity_links
        (organization_id, file_id, framework_type, entity_type, entity_id, link_type, created_at)
       VALUES (:organizationId, :fileId, 'eu_ai_act', 'subcontrol', :entityId, 'evidence', NOW())
       ON CONFLICT (file_id, framework_type, entity_type, entity_id) DO NOTHING`,
      {
        replacements: { organizationId, fileId: parseInt(file.id), entityId: id },
        transaction,
      },
    );
  }

  // Create file entity links for new feedback files
  for (const file of feedbackUploadedFiles) {
    await sequelize.query(
      `INSERT INTO file_entity_links
        (organization_id, file_id, framework_type, entity_type, entity_id, link_type, created_at)
       VALUES (:organizationId, :fileId, 'eu_ai_act', 'subcontrol', :entityId, 'feedback', NOW())
       ON CONFLICT (file_id, framework_type, entity_type, entity_id) DO NOTHING`,
      {
        replacements: { organizationId, fileId: parseInt(file.id), entityId: id },
        transaction,
      },
    );
  }

  // Remove file entity links for deleted files
  for (const fileId of deletedFiles) {
    await sequelize.query(
      `DELETE FROM file_entity_links
       WHERE organization_id = :organizationId
         AND file_id = :fileId
         AND framework_type = 'eu_ai_act'
         AND entity_type = 'subcontrol'
         AND entity_id = :entityId`,
      {
        replacements: { organizationId, fileId, entityId: id },
        transaction,
      },
    );
  }

  // Handle risks if provided
  if (subcontrol.risksDelete !== undefined || subcontrol.risksMitigated !== undefined) {
    const risksDeletedRaw = JSON.parse(subcontrol.risksDelete || "[]");
    const risksMitigatedRaw = JSON.parse(subcontrol.risksMitigated || "[]");

    // Validate that both arrays contain only valid integers
    const risksDeleted = validateRiskArray(risksDeletedRaw, "risksDelete");
    const risksMitigated = validateRiskArray(risksMitigatedRaw, "risksMitigated");

    const risks = (await sequelize.query(
      `SELECT projects_risks_id FROM subcontrols_eu__risks WHERE organization_id = :organizationId AND subcontrol_id = :id`,
      {
        replacements: { organizationId, id },
        transaction,
      },
    )) as [{ projects_risks_id: number }[], number];

    let currentRisks = risks[0].map((r) => r.projects_risks_id!);
    currentRisks = currentRisks.filter((r) => !risksDeleted.includes(r));
    currentRisks = currentRisks.concat(risksMitigated);

    await sequelize.query(
      `DELETE FROM subcontrols_eu__risks WHERE organization_id = :organizationId AND subcontrol_id = :id;`,
      {
        replacements: { organizationId, id },
        transaction,
      },
    );

    if (currentRisks.length > 0) {
      // Create parameterized placeholders for safe insertion
      const placeholders = currentRisks
        .map((_, i) => `(:organizationId, :subcontrol_id${i}, :projects_risks_id${i})`)
        .join(", ");
      const replacements: { [key: string]: any } = { organizationId };

      // Build replacement parameters safely
      currentRisks.forEach((risk, i) => {
        replacements[`subcontrol_id${i}`] = id;
        replacements[`projects_risks_id${i}`] = risk;
      });

      const subcontrolRisksInsertResult = (await sequelize.query(
        `INSERT INTO subcontrols_eu__risks (organization_id, subcontrol_id, projects_risks_id) VALUES ${placeholders} RETURNING projects_risks_id;`,
        {
          replacements,
          transaction,
        },
      )) as [{ projects_risks_id: number }[], number];

      for (let risk of subcontrolRisksInsertResult[0]) {
        (subcontrolResult as any).risks.push(risk.projects_risks_id);
      }
    }
  } else {
    // If no risk updates provided, load existing risks
    const risks = (await sequelize.query(
      `SELECT projects_risks_id FROM subcontrols_eu__risks WHERE organization_id = :organizationId AND subcontrol_id = :id`,
      {
        replacements: { organizationId, id },
        transaction,
      },
    )) as [{ projects_risks_id: number }[], number];
    for (let risk of risks[0]) {
      (subcontrolResult as any).risks.push(risk.projects_risks_id);
    }
  }

  return subcontrolResult;
};

export const addFileToAnswerEU = async (
  questionId: number,
  projectId: number,
  uploadedFiles: {
    id: string;
    fileName: string;
    project_id?: number;
    uploaded_by: number;
    uploaded_time: Date;
  }[],
  deletedFiles: number[],
  organizationId: number,
  transaction: Transaction,
): Promise<QuestionStructEUModel & AnswerEUModel & { evidence_files: any[] }> => {
  // The question's own framework: EU AI Act on a use case, EU AI Act
  // (organization) on the organizational project for a moved question.
  const projectFrameworkId = (await sequelize.query(
    `SELECT pf.id FROM projects_frameworks pf
       JOIN questions_struct_eu q ON q.id = :question_id
      WHERE pf.organization_id = :organizationId AND pf.project_id = :project_id
        AND ${structItemInFrameworkSql("q", "pf.framework_id")}`,
    {
      replacements: { organizationId, project_id: projectId, question_id: questionId },
      transaction,
    },
  )) as [{ id: number }[], number];
  const assessmentId = (await sequelize.query(
    `SELECT id FROM assessments WHERE organization_id = :organizationId AND projects_frameworks_id = :project_framework_id;`,
    {
      replacements: { organizationId, project_framework_id: projectFrameworkId[0][0].id },
      transaction,
    },
  )) as [{ id: number }[], number];

  // Get the answer record
  const answer = (await sequelize.query(
    `SELECT * FROM answers_eu WHERE organization_id = :organizationId AND question_id = :id AND assessment_id = :assessment_id`,
    {
      replacements: { organizationId, id: questionId, assessment_id: assessmentId[0][0].id },
      transaction,
    },
  )) as [AnswerEUModel[], number];

  const answerId = answer[0][0].id;

  // Create file entity links for new evidence files
  for (const file of uploadedFiles) {
    await sequelize.query(
      `INSERT INTO file_entity_links
        (organization_id, file_id, framework_type, entity_type, entity_id, link_type, created_at)
       VALUES (:organizationId, :fileId, 'eu_ai_act', 'assessment', :entityId, 'evidence', NOW())
       ON CONFLICT (file_id, framework_type, entity_type, entity_id) DO NOTHING`,
      {
        replacements: { organizationId, fileId: parseInt(file.id), entityId: answerId },
        transaction,
      },
    );
  }

  // Remove file entity links for deleted files
  for (const fileId of deletedFiles) {
    await sequelize.query(
      `DELETE FROM file_entity_links
       WHERE organization_id = :organizationId
         AND file_id = :fileId
         AND framework_type = 'eu_ai_act'
         AND entity_type = 'assessment'
         AND entity_id = :entityId`,
      {
        replacements: { organizationId, fileId, entityId: answerId },
        transaction,
      },
    );
  }

  const question = (await sequelize.query(`SELECT * FROM questions_struct_eu WHERE id = :id`, {
    replacements: { id: answer[0][0].question_id },
    transaction,
  })) as [QuestionStructEUModel[], number];

  // Fetch evidence files from file_entity_links
  const evidenceFilesMap = await getEvidenceFilesForEntities(
    organizationId,
    "eu_ai_act",
    "assessment",
    [answerId!],
    "evidence",
  );

  const result = {
    ...answer[0][0],
    evidence_files: evidenceFilesMap.get(answerId!) || [],
    question: question[0][0].question,
    order_no: question[0][0].order_no,
    hint: question[0][0].hint,
    priority_level: question[0][0].priority_level,
    answer_type: question[0][0].answer_type,
    input_type: question[0][0].input_type,
    evidence_required: question[0][0].evidence_required,
    is_required: question[0][0].is_required,
    subtopic_id: question[0][0].subtopic_id,
  };

  return result as unknown as QuestionStructEUModel & AnswerEUModel & { evidence_files: any[] };
};

export const updateQuestionEUByIdQuery = async (
  id: number,
  question: Partial<
    AnswerEU & {
      risksDelete: number[];
      risksMitigated: number[];
      delete?: number[];
      evidence_files?: { id: string | number }[];
    }
  >,
  organizationId: number,
  transaction: Transaction,
): Promise<AnswerEU | null> => {
  const updateQuestion: Partial<Record<keyof AnswerEU, any>> & { organizationId?: number } = {};
  const setClause: string[] = [];

  // Handle answer and status (no longer handling evidence_files JSONB)
  ["answer", "status"].forEach((f) => {
    if (question[f as keyof AnswerEU] !== undefined) {
      updateQuestion[f as keyof AnswerEU] = question[f as keyof AnswerEU];
      if (f === "answer" && !question[f]) {
        updateQuestion[f as keyof AnswerEU] = "";
      }
      setClause.push(`${f} = :${f}`);
    }
  });

  let answer: any;

  if (setClause.length === 0) {
    // No fields to update, just fetch the existing answer; the save still
    // reviews work copied from a use case on upgrade.
    const result = await sequelize.query(
      `UPDATE answers_eu SET copied_from_project_id = NULL
        WHERE organization_id = :organizationId AND id = :id RETURNING *`,
      {
        replacements: { organizationId, id },
        mapToModel: true,
        model: AnswerEUModel,
        transaction,
      },
    );
    answer = Array.isArray(result[0]) && result[0].length > 0 ? result[0][0] : (result[0] as any);
    if (!answer) return null;
  } else {
    // A save is the review of work copied from a use case on upgrade.
    const query = `UPDATE answers_eu SET ${setClause.join(", ")}, copied_from_project_id = NULL WHERE organization_id = :organizationId AND id = :id RETURNING *;`;

    updateQuestion.organizationId = organizationId;
    updateQuestion.id = id;

    const result = await sequelize.query(query, {
      replacements: updateQuestion,
      mapToModel: true,
      model: AnswerEUModel,
      transaction,
    });
    answer = Array.isArray(result[0]) && result[0].length > 0 ? result[0][0] : (result[0] as any);
  }

  (answer as any).dataValues.risks = [];

  // Handle file operations via file_entity_links only
  // Create file entity links for new evidence files
  if (question.evidence_files && Array.isArray(question.evidence_files)) {
    for (const file of question.evidence_files) {
      const fileData = file as { id: string };
      await sequelize.query(
        `INSERT INTO file_entity_links
          (organization_id, file_id, framework_type, entity_type, entity_id, link_type, created_at)
         VALUES (:organizationId, :fileId, 'eu_ai_act', 'assessment', :entityId, 'evidence', NOW())
         ON CONFLICT (file_id, framework_type, entity_type, entity_id) DO NOTHING`,
        {
          replacements: { organizationId, fileId: parseInt(fileData.id), entityId: id },
          transaction,
        },
      );
    }
  }

  // Remove file entity links for deleted files
  if (question.delete && Array.isArray(question.delete)) {
    for (const fileId of question.delete) {
      await sequelize.query(
        `DELETE FROM file_entity_links
         WHERE organization_id = :organizationId
           AND file_id = :fileId
           AND framework_type = 'eu_ai_act'
           AND entity_type = 'assessment'
           AND entity_id = :entityId`,
        {
          replacements: { organizationId, fileId, entityId: id },
          transaction,
        },
      );
    }
  }

  // Fetch current evidence files from file_entity_links
  const evidenceFilesMap = await getEvidenceFilesForEntities(
    organizationId,
    "eu_ai_act",
    "assessment",
    [id],
    "evidence",
  );
  (answer as any).dataValues.evidence_files = evidenceFilesMap.get(id) || [];

  const risks = (await sequelize.query(
    `SELECT projects_risks_id FROM answers_eu__risks WHERE organization_id = :organizationId AND answer_id = :id`,
    {
      replacements: { organizationId, id },
      transaction,
    },
  )) as [AnswerEURisksModel[], number];
  let currentRisks = risks[0].map((r) => r.projects_risks_id!);
  currentRisks = currentRisks.filter(
    (r) => !validateRiskArray(question.risksDelete || [], "risksDelete").includes(r),
  );
  currentRisks = currentRisks.concat(
    validateRiskArray(question.risksMitigated || [], "risksMitigated"),
  );

  await sequelize.query(
    `DELETE FROM answers_eu__risks WHERE organization_id = :organizationId AND answer_id = :id;`,
    {
      replacements: { organizationId, id },
      transaction,
    },
  );
  if (currentRisks.length > 0) {
    // Create parameterized placeholders for safe insertion
    const placeholders = currentRisks
      .map((_, i) => `(:organizationId, :answer_id${i}, :projects_risks_id${i})`)
      .join(", ");
    const replacements: { [key: string]: any } = { organizationId };

    // Build replacement parameters safely
    currentRisks.forEach((risk, i) => {
      replacements[`answer_id${i}`] = id;
      replacements[`projects_risks_id${i}`] = risk;
    });

    const subClauseRisksInsertResult = (await sequelize.query(
      `INSERT INTO answers_eu__risks (organization_id, answer_id, projects_risks_id) VALUES ${placeholders} RETURNING projects_risks_id;`,
      {
        replacements,
        transaction,
      },
    )) as [{ projects_risks_id: number }[], number];
    for (let risk of subClauseRisksInsertResult[0]) {
      (answer as any).dataValues.risks.push(risk.projects_risks_id);
    }
  }

  return answer;
};

export const deleteAssessmentEUByProjectIdQuery = async (
  projectFrameworkId: number,
  organizationId: number,
  transaction: Transaction,
) => {
  const assessmentId = (await sequelize.query(
    `SELECT id FROM assessments WHERE organization_id = :organizationId AND projects_frameworks_id = :projects_frameworks_id`,
    {
      replacements: { organizationId, projects_frameworks_id: projectFrameworkId },
      transaction,
    },
  )) as [{ id: number }[], number];
  if (assessmentId[0].length === 0) {
    return false;
  }

  // Get all answer IDs to clean up file_entity_links
  const answerIds = (await sequelize.query(
    `SELECT id FROM answers_eu WHERE organization_id = :organizationId AND assessment_id = :assessment_id`,
    {
      replacements: { organizationId, assessment_id: assessmentId[0][0].id },
      transaction,
    },
  )) as [{ id: number }[], number];

  // Clean up file_entity_links for answers (evidence files)
  if (answerIds[0].length > 0) {
    await sequelize.query(
      `DELETE FROM file_entity_links
       WHERE organization_id = :organizationId
         AND framework_type = 'eu_ai_act'
         AND entity_type = 'assessment'
         AND entity_id IN (:entityIds)`,
      {
        replacements: { organizationId, entityIds: answerIds[0].map((a) => a.id) },
        transaction,
      },
    );
  }

  // Delete answers_eu__risks first (FK: answer_id -> answers_eu.id)
  await sequelize.query(
    `DELETE FROM answers_eu__risks WHERE organization_id = :organizationId AND answer_id IN (SELECT id FROM answers_eu WHERE organization_id = :organizationId AND assessment_id = :assessment_id)`,
    {
      replacements: { organizationId, assessment_id: assessmentId[0][0].id },
      transaction,
    },
  );
  await sequelize.query(
    `DELETE FROM answers_eu WHERE organization_id = :organizationId AND assessment_id = :assessment_id`,
    {
      replacements: { organizationId, assessment_id: assessmentId[0][0].id },
      transaction,
    },
  );
  const result = await sequelize.query(
    `DELETE FROM assessments WHERE organization_id = :organizationId AND id = :assessment_id RETURNING *`,
    {
      replacements: { organizationId, assessment_id: assessmentId[0][0].id },
      mapToModel: true,
      model: AssessmentEUModel,
      type: QueryTypes.DELETE,
      transaction,
    },
  );
  return result.length > 0;
};

export const deleteComplianeEUByProjectIdQuery = async (
  projectFrameworkId: number,
  organizationId: number,
  transaction: Transaction,
) => {
  const controlIds = (await sequelize.query(
    `SELECT id FROM controls_eu WHERE organization_id = :organizationId AND projects_frameworks_id = :projects_frameworks_id`,
    {
      replacements: { organizationId, projects_frameworks_id: projectFrameworkId },
      transaction,
    },
  )) as [{ id: number }[], number];
  if (controlIds[0].length === 0) {
    return false;
  }

  // Get all subcontrol IDs to clean up file_entity_links
  const subcontrolIds = (await sequelize.query(
    `SELECT id FROM subcontrols_eu WHERE organization_id = :organizationId AND control_id IN (:controlIds)`,
    {
      replacements: { organizationId, controlIds: controlIds[0].map((c) => c.id) },
      transaction,
    },
  )) as [{ id: number }[], number];

  // Clean up file_entity_links for subcontrols (evidence and feedback files)
  if (subcontrolIds[0].length > 0) {
    await sequelize.query(
      `DELETE FROM file_entity_links
       WHERE organization_id = :organizationId
         AND framework_type = 'eu_ai_act'
         AND entity_type = 'subcontrol'
         AND entity_id IN (:entityIds)`,
      {
        replacements: { organizationId, entityIds: subcontrolIds[0].map((s) => s.id) },
        transaction,
      },
    );
  }

  for (let control of controlIds[0]) {
    // Delete controls_eu__risks first (FK: control_id -> controls_eu.id)
    await sequelize.query(
      `DELETE FROM controls_eu__risks WHERE organization_id = :organizationId AND control_id = :control_id`,
      { replacements: { organizationId, control_id: control.id }, transaction },
    );
    await sequelize.query(
      `DELETE FROM subcontrols_eu WHERE organization_id = :organizationId AND control_id = :control_id`,
      { replacements: { organizationId, control_id: control.id }, transaction },
    );
  }
  const result = await sequelize.query(
    `DELETE FROM controls_eu WHERE organization_id = :organizationId AND projects_frameworks_id = :projects_frameworks_id RETURNING *`,
    {
      replacements: { organizationId, projects_frameworks_id: projectFrameworkId },
      mapToModel: true,
      model: ControlEUModel,
      type: QueryTypes.DELETE,
      transaction,
    },
  );
  return result.length > 0;
};

export const deleteProjectFrameworkEUQuery = async (
  projectId: number,
  organizationId: number,
  transaction: Transaction,
  frameworkId: number = EU_AI_ACT_FRAMEWORK_ID,
) => {
  const projectFrameworkId = (await sequelize.query(
    `SELECT id FROM projects_frameworks WHERE organization_id = :organizationId AND project_id = :project_id AND framework_id = :frameworkId`,
    {
      replacements: { organizationId, project_id: projectId, frameworkId },
      transaction,
    },
  )) as [{ id: number }[], number];
  const assessmentDeleted = await deleteAssessmentEUByProjectIdQuery(
    projectFrameworkId[0][0].id,
    organizationId,
    transaction,
  );
  const complianceDeleted = await deleteComplianeEUByProjectIdQuery(
    projectFrameworkId[0][0].id,
    organizationId,
    transaction,
  );
  const result = await sequelize.query(
    `DELETE FROM projects_frameworks WHERE organization_id = :organizationId AND project_id = :project_id AND framework_id = :frameworkId RETURNING *`,
    {
      replacements: { organizationId, project_id: projectId, frameworkId },
      mapToModel: true,
      model: ProjectFrameworksModel,
      type: QueryTypes.DELETE,
      transaction,
    },
  );
  return result.length > 0 && assessmentDeleted && complianceDeleted;
};

/**
 * EU AI Act (organization), framework 29: the EU AI Act controls and
 * assessment questions moved to it, in the EU AI Act's own tables, built and
 * removed by the same functions as a use case's EU AI Act.
 */
export const createEUAIActOrganizationFrameworkQuery = (
  projectId: number,
  enable_ai_data_insertion: boolean,
  organizationId: number,
  transaction: Transaction,
  is_mock_data: boolean = false,
) =>
  createEUFrameworkQuery(
    projectId,
    enable_ai_data_insertion,
    organizationId,
    transaction,
    is_mock_data,
    EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID,
  );

export const deleteProjectFrameworkEUAIActOrganizationQuery = (
  projectId: number,
  organizationId: number,
  transaction: Transaction,
) =>
  deleteProjectFrameworkEUQuery(
    projectId,
    organizationId,
    transaction,
    EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID,
  );

/**
 * Whether every id is a subcontrol of `controlId` in this organization. A
 * control's save names its subcontrols in the body, so an id of another
 * control (another use case's) must be refused before anything is written.
 * An empty list is true; a malformed id is false.
 */
export const subcontrolsBelongToControlQuery = async (
  controlId: number,
  subcontrolIds: unknown[],
  organizationId: number,
  transaction?: Transaction,
): Promise<boolean> => {
  const ids = [...new Set(subcontrolIds.map((id) => Number(id)))];
  if (ids.length === 0) return true;
  if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) return false;
  const rows = await sequelize.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM subcontrols_eu
      WHERE organization_id = :organizationId AND control_id = :controlId AND id IN (:ids)`,
    { replacements: { organizationId, controlId, ids }, type: QueryTypes.SELECT, transaction },
  );
  return rows[0]?.n === ids.length;
};
