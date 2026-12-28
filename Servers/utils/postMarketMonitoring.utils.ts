import { Transaction } from "sequelize";
import { projectVisibilitySql } from "./projectVisibility.utils";
import { NotFoundException } from "../domain.layer/exceptions/custom.exception";
import { sequelize } from "../database/db";
import { effectiveRiskLevelSql, riskLevelRankSql } from "./riskLevel.utils";
import {
  IPMMConfig,
  IPMMConfigCreateRequest,
  IPMMConfigUpdateRequest,
  IPMMQuestion,
  IPMMQuestionCreate,
  IPMMQuestionUpdate,
  IPMMCycle,
  IPMMResponse,
  IPMMResponseSave,
  IPMMReport,
  IPMMContextSnapshot,
  IPMMConfigWithDetails,
  IPMMCycleWithDetails,
} from "../domain.layer/interfaces/i.postMarketMonitoring";
import { assertOrganizationMember } from "./modelReferences.utils";
import { QueryTypes } from "sequelize";

const NOT_A_MEMBER = "User must be a member of this organization";

// ============================================================================
// Configuration Queries
// ============================================================================

/**
 * Rows affected by a raw DELETE. Sequelize returns [results, metadata], and
 * with Postgres the metadata is the driver's result object, not a number, so
 * `metadata > 0` is always false and a successful delete read as "not found".
 */
const affectedRows = (metadata: unknown): number =>
  typeof metadata === "number"
    ? metadata
    : ((metadata as { rowCount?: number } | null)?.rowCount ?? 0);

export const getPMMConfigByProjectIdQuery = async (
  projectId: number,
  organizationId: number,
): Promise<IPMMConfigWithDetails | null> => {
  const result = (await sequelize.query(
    `SELECT
      c.*,
      p.project_title,
      u.name as escalation_contact_name,
      u.email as escalation_contact_email,
      (SELECT COUNT(*) FROM post_market_monitoring_questions WHERE organization_id = :organizationId AND config_id = c.id) as questions_count
    FROM post_market_monitoring_configs c
    LEFT JOIN projects p ON c.project_id = p.id AND p.organization_id = :organizationId
    LEFT JOIN users u ON c.escalation_contact_id = u.id AND EXISTS (SELECT 1 FROM organization_members om WHERE om.user_id = u.id AND om.organization_id = :organizationId)
    WHERE c.organization_id = :organizationId AND c.project_id = :projectId;`,
    {
      replacements: { projectId, organizationId },
    },
  )) as [IPMMConfigWithDetails[], number];

  if (result[0].length === 0) return null;

  const config = result[0][0];

  // Get active cycle if exists
  const activeCycle = await getActiveCycleByConfigIdQuery(config.id!, organizationId);
  config.active_cycle = activeCycle;

  return config;
};

export const createPMMConfigQuery = async (
  configData: IPMMConfigCreateRequest,
  userId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<IPMMConfig> => {
  await assertOrganizationMember(
    configData.escalation_contact_id || null,
    organizationId,
    "escalation_contact_id",
    NOT_A_MEMBER,
    transaction ?? null,
  );
  const result = (await sequelize.query(
    `INSERT INTO post_market_monitoring_configs (
      organization_id, project_id, is_active, frequency_value, frequency_unit, start_date,
      reminder_days, escalation_days, escalation_contact_id,
      notification_hour, created_by
    ) VALUES (
      :organizationId, :project_id, :is_active, :frequency_value, :frequency_unit, :start_date,
      :reminder_days, :escalation_days, :escalation_contact_id,
      :notification_hour, :created_by
    ) RETURNING *;`,
    {
      replacements: {
        organizationId,
        project_id: configData.project_id,
        // Creating a configuration is how monitoring is turned on (the toggle
        // on the Monitoring tab), so it is active unless the caller says not.
        // The column defaults to FALSE, and the scheduler only reads active
        // configurations, so leaving it out left monitoring off.
        is_active: configData.is_active ?? true,
        frequency_value: configData.frequency_value ?? 30,
        frequency_unit: configData.frequency_unit ?? "days",
        start_date: configData.start_date || null,
        reminder_days: configData.reminder_days ?? 3,
        escalation_days: configData.escalation_days ?? 7,
        escalation_contact_id: configData.escalation_contact_id || null,
        notification_hour: configData.notification_hour ?? 9,
        created_by: userId,
      },
      transaction,
    },
  )) as [IPMMConfig[], number];

  return result[0][0];
};

export const updatePMMConfigQuery = async (
  configId: number,
  updateData: IPMMConfigUpdateRequest,
  organizationId: number,
  transaction?: Transaction,
): Promise<IPMMConfig | null> => {
  // Only a new contact is checked, so a stored one who left does not block other edits.
  if (updateData.escalation_contact_id !== undefined) {
    const current = (await sequelize.query(
      `SELECT escalation_contact_id FROM post_market_monitoring_configs
        WHERE organization_id = :organizationId AND id = :configId`,
      { replacements: { configId, organizationId }, type: QueryTypes.SELECT, transaction },
    )) as { escalation_contact_id: number | null }[];
    if (updateData.escalation_contact_id !== current[0]?.escalation_contact_id) {
      await assertOrganizationMember(
        updateData.escalation_contact_id,
        organizationId,
        "escalation_contact_id",
        NOT_A_MEMBER,
        transaction ?? null,
      );
    }
  }

  const setClauses: string[] = [];
  const replacements: Record<string, any> = { configId, organizationId };

  if (updateData.is_active !== undefined) {
    setClauses.push("is_active = :is_active");
    replacements.is_active = updateData.is_active;
  }
  if (updateData.frequency_value !== undefined) {
    setClauses.push("frequency_value = :frequency_value");
    replacements.frequency_value = updateData.frequency_value;
  }
  if (updateData.frequency_unit !== undefined) {
    setClauses.push("frequency_unit = :frequency_unit");
    replacements.frequency_unit = updateData.frequency_unit;
  }
  if (updateData.start_date !== undefined) {
    setClauses.push("start_date = :start_date");
    replacements.start_date = updateData.start_date;
  }
  if (updateData.reminder_days !== undefined) {
    setClauses.push("reminder_days = :reminder_days");
    replacements.reminder_days = updateData.reminder_days;
  }
  if (updateData.escalation_days !== undefined) {
    setClauses.push("escalation_days = :escalation_days");
    replacements.escalation_days = updateData.escalation_days;
  }
  if (updateData.escalation_contact_id !== undefined) {
    setClauses.push("escalation_contact_id = :escalation_contact_id");
    replacements.escalation_contact_id = updateData.escalation_contact_id;
  }
  if (updateData.notification_hour !== undefined) {
    setClauses.push("notification_hour = :notification_hour");
    replacements.notification_hour = updateData.notification_hour;
  }

  setClauses.push("updated_at = NOW()");

  if (setClauses.length === 1) {
    // Only updated_at, nothing to update
    const result = (await sequelize.query(
      `SELECT * FROM post_market_monitoring_configs WHERE organization_id = :organizationId AND id = :configId;`,
      { replacements: { configId, organizationId }, transaction },
    )) as [IPMMConfig[], number];
    return result[0][0] || null;
  }

  const result = (await sequelize.query(
    `UPDATE post_market_monitoring_configs
     SET ${setClauses.join(", ")}
     WHERE organization_id = :organizationId AND id = :configId
     RETURNING *;`,
    { replacements, transaction },
  )) as [IPMMConfig[], number];

  return result[0][0] || null;
};

export const deletePMMConfigQuery = async (
  configId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<boolean> => {
  const [, metadata] = await sequelize.query(
    `DELETE FROM post_market_monitoring_configs WHERE organization_id = :organizationId AND id = :configId;`,
    { replacements: { configId, organizationId }, transaction },
  );
  return affectedRows(metadata) > 0;
};

export const getActiveConfigsForNotificationHourQuery = async (
  hour: number,
  organizationId: number,
): Promise<IPMMConfigWithDetails[]> => {
  const result = (await sequelize.query(
    `SELECT
      c.*,
      p.project_title,
      u.name as escalation_contact_name,
      u.email as escalation_contact_email
    FROM post_market_monitoring_configs c
    LEFT JOIN projects p ON c.project_id = p.id AND p.organization_id = :organizationId
    LEFT JOIN users u ON c.escalation_contact_id = u.id AND EXISTS (SELECT 1 FROM organization_members om WHERE om.user_id = u.id AND om.organization_id = :organizationId)
    WHERE c.organization_id = :organizationId AND c.is_active = true AND c.notification_hour = :hour;`,
    { replacements: { hour, organizationId } },
  )) as [IPMMConfigWithDetails[], number];

  return result[0];
};

// ============================================================================
// Question Queries
// ============================================================================

export const getPMMQuestionsQuery = async (
  configId: number | null,
  organizationId: number,
): Promise<IPMMQuestion[]> => {
  const whereClause = configId === null ? "config_id IS NULL" : "config_id = :configId";

  const result = (await sequelize.query(
    `SELECT * FROM post_market_monitoring_questions
     WHERE organization_id = :organizationId AND ${whereClause}
     ORDER BY display_order ASC;`,
    { replacements: { configId, organizationId } },
  )) as [IPMMQuestion[], number];

  return result[0];
};

/**
 * `isSystemDefault` is set only when seeding the default questions, never
 * from a request body, so a user cannot add a question that cannot be deleted.
 */
export const addPMMQuestionQuery = async (
  questionData: IPMMQuestionCreate,
  organizationId: number,
  transaction?: Transaction,
  isSystemDefault = false,
): Promise<IPMMQuestion> => {
  // Get next display order
  const orderResult = (await sequelize.query(
    `SELECT COALESCE(MAX(display_order), 0) + 1 as next_order
     FROM post_market_monitoring_questions
     WHERE organization_id = :organizationId AND ${questionData.config_id ? "config_id = :configId" : "config_id IS NULL"};`,
    { replacements: { configId: questionData.config_id, organizationId }, transaction },
  )) as [{ next_order: number }[], number];

  const nextOrder = questionData.display_order ?? orderResult[0][0].next_order;

  const result = (await sequelize.query(
    `INSERT INTO post_market_monitoring_questions (
      organization_id, config_id, question_text, question_type, options,
      suggestion_text, is_required, is_system_default, allows_flag_for_concern,
      display_order, eu_ai_act_article
    ) VALUES (
      :organizationId, :config_id, :question_text, :question_type, :options,
      :suggestion_text, :is_required, :is_system_default, :allows_flag_for_concern,
      :display_order, :eu_ai_act_article
    ) RETURNING *;`,
    {
      replacements: {
        organizationId,
        config_id: questionData.config_id || null,
        question_text: questionData.question_text,
        question_type: questionData.question_type,
        options: JSON.stringify(questionData.options || []),
        suggestion_text: questionData.suggestion_text || null,
        is_required: questionData.is_required ?? true,
        is_system_default: isSystemDefault,
        allows_flag_for_concern: questionData.allows_flag_for_concern ?? true,
        display_order: nextOrder,
        eu_ai_act_article: questionData.eu_ai_act_article || null,
      },
      transaction,
    },
  )) as [IPMMQuestion[], number];

  return result[0][0];
};

export const updatePMMQuestionQuery = async (
  questionId: number,
  updateData: IPMMQuestionUpdate,
  organizationId: number,
  transaction?: Transaction,
): Promise<IPMMQuestion | null> => {
  const setClauses: string[] = [];
  const replacements: Record<string, any> = { questionId, organizationId };

  if (updateData.question_text !== undefined) {
    setClauses.push("question_text = :question_text");
    replacements.question_text = updateData.question_text;
  }
  if (updateData.question_type !== undefined) {
    setClauses.push("question_type = :question_type");
    replacements.question_type = updateData.question_type;
  }
  if (updateData.options !== undefined) {
    setClauses.push("options = :options");
    replacements.options = JSON.stringify(updateData.options);
  }
  if (updateData.suggestion_text !== undefined) {
    setClauses.push("suggestion_text = :suggestion_text");
    replacements.suggestion_text = updateData.suggestion_text;
  }
  if (updateData.is_required !== undefined) {
    setClauses.push("is_required = :is_required");
    replacements.is_required = updateData.is_required;
  }
  if (updateData.allows_flag_for_concern !== undefined) {
    setClauses.push("allows_flag_for_concern = :allows_flag_for_concern");
    replacements.allows_flag_for_concern = updateData.allows_flag_for_concern;
  }
  if (updateData.display_order !== undefined) {
    setClauses.push("display_order = :display_order");
    replacements.display_order = updateData.display_order;
  }
  if (updateData.eu_ai_act_article !== undefined) {
    setClauses.push("eu_ai_act_article = :eu_ai_act_article");
    replacements.eu_ai_act_article = updateData.eu_ai_act_article;
  }

  if (setClauses.length === 0) {
    const result = (await sequelize.query(
      `SELECT * FROM post_market_monitoring_questions WHERE organization_id = :organizationId AND id = :questionId;`,
      { replacements: { questionId, organizationId }, transaction },
    )) as [IPMMQuestion[], number];
    return result[0][0] || null;
  }

  const result = (await sequelize.query(
    `UPDATE post_market_monitoring_questions
     SET ${setClauses.join(", ")}
     WHERE organization_id = :organizationId AND id = :questionId
     RETURNING *;`,
    { replacements, transaction },
  )) as [IPMMQuestion[], number];

  return result[0][0] || null;
};

export const deletePMMQuestionQuery = async (
  questionId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<boolean> => {
  const [, metadata] = await sequelize.query(
    `DELETE FROM post_market_monitoring_questions
     WHERE organization_id = :organizationId AND id = :questionId AND is_system_default = false;`,
    { replacements: { questionId, organizationId }, transaction },
  );
  return affectedRows(metadata) > 0;
};

export const reorderPMMQuestionsQuery = async (
  questionOrders: Array<{ id: number; display_order: number }>,
  organizationId: number,
  transaction?: Transaction,
): Promise<void> => {
  for (const item of questionOrders) {
    await sequelize.query(
      `UPDATE post_market_monitoring_questions
       SET display_order = :display_order
       WHERE organization_id = :organizationId AND id = :id;`,
      {
        replacements: { id: item.id, display_order: item.display_order, organizationId },
        transaction,
      },
    );
  }
};

// ============================================================================
// Cycle Queries
// ============================================================================

export const createPMMCycleQuery = async (
  configId: number,
  cycleNumber: number,
  dueAt: Date,
  stakeholderId: number | null,
  organizationId: number,
  transaction?: Transaction,
): Promise<IPMMCycle> => {
  const result = (await sequelize.query(
    `INSERT INTO post_market_monitoring_cycles (
      organization_id, config_id, cycle_number, status, started_at, due_at, assigned_stakeholder_id
    ) VALUES (
      :organizationId, :config_id, :cycle_number, 'pending', NOW(), :due_at, :stakeholder_id
    ) RETURNING *;`,
    {
      replacements: {
        organizationId,
        config_id: configId,
        cycle_number: cycleNumber,
        due_at: dueAt,
        stakeholder_id: stakeholderId,
      },
      transaction,
    },
  )) as [IPMMCycle[], number];

  return result[0][0];
};

export const getActiveCycleByConfigIdQuery = async (
  configId: number,
  organizationId: number,
): Promise<IPMMCycleWithDetails | null> => {
  const result = (await sequelize.query(
    `SELECT
      c.*,
      cfg.project_id,
      p.project_title,
      u.name as stakeholder_name,
      u.email as stakeholder_email,
      cu.name as completed_by_name,
      (SELECT COUNT(*) FROM post_market_monitoring_responses r WHERE r.organization_id = :organizationId AND r.cycle_id = c.id AND r.is_flagged = true) > 0 as has_flagged_concerns,
      (SELECT COUNT(*) FROM post_market_monitoring_responses r WHERE r.organization_id = :organizationId AND r.cycle_id = c.id) as responses_count,
      (SELECT COUNT(*) FROM post_market_monitoring_questions q WHERE q.organization_id = :organizationId AND q.config_id = c.config_id) as questions_count,
      (c.status <> 'completed' AND c.due_at < NOW()) as is_overdue
    FROM post_market_monitoring_cycles c
    LEFT JOIN post_market_monitoring_configs cfg ON c.config_id = cfg.id AND cfg.organization_id = :organizationId
    LEFT JOIN projects p ON cfg.project_id = p.id AND p.organization_id = :organizationId
    LEFT JOIN users u ON c.assigned_stakeholder_id = u.id AND EXISTS (SELECT 1 FROM organization_members om WHERE om.user_id = u.id AND om.organization_id = :organizationId)
    LEFT JOIN users cu ON c.completed_by = cu.id
    WHERE c.organization_id = :organizationId AND c.config_id = :configId AND c.status IN ('pending', 'in_progress', 'escalated')
    ORDER BY c.cycle_number DESC
    LIMIT 1;`,
    { replacements: { configId, organizationId } },
  )) as [IPMMCycleWithDetails[], number];

  return result[0][0] || null;
};

export const getActiveCycleByProjectIdQuery = async (
  projectId: number,
  organizationId: number,
): Promise<IPMMCycleWithDetails | null> => {
  const result = (await sequelize.query(
    `SELECT
      c.*,
      cfg.project_id,
      p.project_title,
      u.name as stakeholder_name,
      u.email as stakeholder_email,
      (SELECT COUNT(*) FROM post_market_monitoring_responses r WHERE r.organization_id = :organizationId AND r.cycle_id = c.id) as responses_count,
      (SELECT COUNT(*) FROM post_market_monitoring_questions q WHERE q.organization_id = :organizationId AND q.config_id = c.config_id) as questions_count,
      (c.status <> 'completed' AND c.due_at < NOW()) as is_overdue
    FROM post_market_monitoring_cycles c
    LEFT JOIN post_market_monitoring_configs cfg ON c.config_id = cfg.id AND cfg.organization_id = :organizationId
    LEFT JOIN projects p ON cfg.project_id = p.id AND p.organization_id = :organizationId
    LEFT JOIN users u ON c.assigned_stakeholder_id = u.id AND EXISTS (SELECT 1 FROM organization_members om WHERE om.user_id = u.id AND om.organization_id = :organizationId)
    WHERE c.organization_id = :organizationId AND cfg.project_id = :projectId AND c.status IN ('pending', 'in_progress', 'escalated')
    ORDER BY c.cycle_number DESC
    LIMIT 1;`,
    { replacements: { projectId, organizationId } },
  )) as [IPMMCycleWithDetails[], number];

  return result[0][0] || null;
};

export const getCycleByIdQuery = async (
  cycleId: number,
  organizationId: number,
): Promise<IPMMCycleWithDetails | null> => {
  const result = (await sequelize.query(
    `SELECT
      c.*,
      cfg.project_id,
      p.project_title,
      u.name as stakeholder_name,
      u.email as stakeholder_email,
      cu.name as completed_by_name,
      (SELECT COUNT(*) FROM post_market_monitoring_responses r WHERE r.organization_id = :organizationId AND r.cycle_id = c.id AND r.is_flagged = true) > 0 as has_flagged_concerns,
      (SELECT COUNT(*) FROM post_market_monitoring_responses r WHERE r.organization_id = :organizationId AND r.cycle_id = c.id) as responses_count,
      (SELECT COUNT(*) FROM post_market_monitoring_questions q WHERE q.organization_id = :organizationId AND q.config_id = c.config_id) as questions_count,
      (c.status <> 'completed' AND c.due_at < NOW()) as is_overdue
    FROM post_market_monitoring_cycles c
    LEFT JOIN post_market_monitoring_configs cfg ON c.config_id = cfg.id AND cfg.organization_id = :organizationId
    LEFT JOIN projects p ON cfg.project_id = p.id AND p.organization_id = :organizationId
    LEFT JOIN users u ON c.assigned_stakeholder_id = u.id AND EXISTS (SELECT 1 FROM organization_members om WHERE om.user_id = u.id AND om.organization_id = :organizationId)
    LEFT JOIN users cu ON c.completed_by = cu.id
    WHERE c.organization_id = :organizationId AND c.id = :cycleId;`,
    { replacements: { cycleId, organizationId } },
  )) as [IPMMCycleWithDetails[], number];

  return result[0][0] || null;
};

export const getPendingCyclesForProcessingQuery = async (
  organizationId: number,
): Promise<IPMMCycleWithDetails[]> => {
  const result = (await sequelize.query(
    `SELECT
      c.*,
      cfg.project_id,
      cfg.reminder_days,
      cfg.escalation_days,
      cfg.escalation_contact_id,
      p.project_title,
      u.name as stakeholder_name,
      u.email as stakeholder_email,
      eu.name as escalation_contact_name,
      eu.email as escalation_contact_email
    FROM post_market_monitoring_cycles c
    JOIN post_market_monitoring_configs cfg ON c.config_id = cfg.id AND cfg.organization_id = :organizationId
    LEFT JOIN projects p ON cfg.project_id = p.id AND p.organization_id = :organizationId
    LEFT JOIN users u ON c.assigned_stakeholder_id = u.id AND EXISTS (SELECT 1 FROM organization_members om WHERE om.user_id = u.id AND om.organization_id = :organizationId)
    LEFT JOIN users eu ON cfg.escalation_contact_id = eu.id AND EXISTS (SELECT 1 FROM organization_members om WHERE om.user_id = eu.id AND om.organization_id = :organizationId)
    WHERE c.organization_id = :organizationId AND cfg.is_active = true
      AND c.status IN ('pending', 'in_progress', 'escalated');`,
    { replacements: { organizationId } },
  )) as [IPMMCycleWithDetails[], number];

  return result[0];
};

/**
 * Lock the cycle row for the rest of the transaction, so concurrent saves,
 * flags and submits of one cycle run one after the other: the
 * read-compare-save that decides whether a flag is new (and is emailed)
 * cannot interleave. Returns the cycle's status, or null when it is not
 * this organization's.
 */
export const lockCycleForUpdateQuery = async (
  cycleId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<{ id: number; status: string } | null> => {
  const result = (await sequelize.query(
    `SELECT id, status FROM post_market_monitoring_cycles
     WHERE organization_id = :organizationId AND id = :cycleId
     FOR UPDATE;`,
    { replacements: { cycleId, organizationId }, transaction },
  )) as [{ id: number; status: string }[], number];

  return result[0][0] || null;
};

/**
 * A pending cycle becomes in progress when answers are first saved. Only a
 * pending cycle moves: an escalated cycle stays escalated and a completed
 * one stays completed.
 */
export const markCycleInProgressQuery = async (
  cycleId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE post_market_monitoring_cycles
     SET status = 'in_progress'
     WHERE organization_id = :organizationId AND id = :cycleId AND status = 'pending';`,
    { replacements: { cycleId, organizationId }, transaction },
  );
};

/** Records that the cycle's initial email was queued, so it is sent once. */
export const markCycleInitialNotificationSentQuery = async (
  cycleId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE post_market_monitoring_cycles
     SET initial_notification_sent_at = NOW()
     WHERE organization_id = :organizationId AND id = :cycleId;`,
    { replacements: { cycleId, organizationId }, transaction },
  );
};

export const markCycleReminderSentQuery = async (
  cycleId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE post_market_monitoring_cycles
     SET reminder_sent_at = NOW()
     WHERE organization_id = :organizationId AND id = :cycleId;`,
    { replacements: { cycleId, organizationId }, transaction },
  );
};

export const markCycleEscalationSentQuery = async (
  cycleId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE post_market_monitoring_cycles
     SET escalation_sent_at = NOW(), status = 'escalated'
     WHERE organization_id = :organizationId AND id = :cycleId;`,
    { replacements: { cycleId, organizationId }, transaction },
  );
};

export const completeCycleQuery = async (
  cycleId: number,
  userId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE post_market_monitoring_cycles
     SET status = 'completed', completed_at = NOW(), completed_by = :userId
     WHERE organization_id = :organizationId AND id = :cycleId;`,
    { replacements: { cycleId, userId, organizationId }, transaction },
  );
};

export const reassignCycleStakeholderQuery = async (
  cycleId: number,
  newStakeholderId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE post_market_monitoring_cycles
     SET assigned_stakeholder_id = :stakeholderId
     WHERE organization_id = :organizationId AND id = :cycleId;`,
    { replacements: { cycleId, stakeholderId: newStakeholderId, organizationId }, transaction },
  );
};

export const getLatestCycleNumberQuery = async (
  configId: number,
  organizationId: number,
): Promise<number> => {
  const result = (await sequelize.query(
    `SELECT COALESCE(MAX(cycle_number), 0) as latest_cycle
     FROM post_market_monitoring_cycles
     WHERE organization_id = :organizationId AND config_id = :configId;`,
    { replacements: { configId, organizationId } },
  )) as [{ latest_cycle: number }[], number];

  return result[0][0].latest_cycle;
};

// ============================================================================
// Response Queries
// ============================================================================

/** Longest concern text kept with a flag. */
export const MAX_FLAG_REASON_LENGTH = 2000;

export const savePMMResponseQuery = async (
  cycleId: number,
  responseData: IPMMResponseSave,
  organizationId: number,
  transaction?: Transaction,
): Promise<IPMMResponse> => {
  const result = (await sequelize.query(
    `INSERT INTO post_market_monitoring_responses (
      organization_id, cycle_id, question_id, response_value, is_flagged, flag_reason
    )
    SELECT :organizationId, c.id, q.id, :response_value, COALESCE(:is_flagged, false),
      CASE WHEN COALESCE(:is_flagged, false) THEN :flag_reason ELSE NULL END
    FROM post_market_monitoring_cycles c
    JOIN post_market_monitoring_questions q
      ON q.id = :question_id
     AND q.organization_id = :organizationId
     AND (q.config_id = c.config_id OR q.config_id IS NULL)
    WHERE c.id = :cycle_id AND c.organization_id = :organizationId
    ON CONFLICT (cycle_id, question_id)
    DO UPDATE SET
      response_value = :response_value,
      -- A save that leaves the flag out keeps the stored flag (and its reason).
      is_flagged = COALESCE(:is_flagged, post_market_monitoring_responses.is_flagged),
      -- Unflagging clears the reason; a flag without a new reason keeps the old one.
      flag_reason = CASE
        WHEN :is_flagged IS NOT NULL AND NOT :is_flagged THEN NULL
        ELSE COALESCE(:flag_reason, post_market_monitoring_responses.flag_reason)
      END,
      updated_at = NOW()
    WHERE post_market_monitoring_responses.organization_id = :organizationId
    RETURNING *;`,
    {
      replacements: {
        organizationId,
        cycle_id: cycleId,
        question_id: responseData.question_id,
        response_value: JSON.stringify(responseData.response_value),
        // null, not false: an omitted flag keeps the stored one (COALESCE above).
        is_flagged: responseData.is_flagged ?? null,
        // Capped as a backstop; the flag path rejects longer text with a 400.
        flag_reason: responseData.flag_reason?.trim().slice(0, MAX_FLAG_REASON_LENGTH) || null,
      },
      transaction,
    },
  )) as [IPMMResponse[], number];

  // The SELECT returns no row when the cycle or the question is not this
  // organization's (or the question is not one of the cycle's): refuse it.
  const saved = result[0][0];
  if (!saved) {
    throw new NotFoundException(
      "Question not found in this cycle",
      "PMMResponse",
      responseData.question_id,
    );
  }
  return saved;
};

export const savePMMResponsesQuery = async (
  cycleId: number,
  responses: IPMMResponseSave[],
  organizationId: number,
  transaction?: Transaction,
): Promise<IPMMResponse[]> => {
  const savedResponses: IPMMResponse[] = [];

  for (const response of responses) {
    const saved = await savePMMResponseQuery(cycleId, response, organizationId, transaction);
    savedResponses.push(saved);
  }

  return savedResponses;
};

export const getPMMResponsesQuery = async (
  cycleId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<IPMMResponse[]> => {
  const result = (await sequelize.query(
    `SELECT
      r.*,
      q.question_text,
      q.question_type,
      q.suggestion_text,
      q.eu_ai_act_article
    FROM post_market_monitoring_responses r
    JOIN post_market_monitoring_questions q ON r.question_id = q.id AND q.organization_id = :organizationId
    WHERE r.organization_id = :organizationId AND r.cycle_id = :cycleId
    ORDER BY q.display_order ASC;`,
    { replacements: { cycleId, organizationId }, transaction },
  )) as [IPMMResponse[], number];

  return result[0];
};

export const getFlaggedResponsesQuery = async (
  cycleId: number,
  organizationId: number,
): Promise<IPMMResponse[]> => {
  const result = (await sequelize.query(
    `SELECT
      r.*,
      q.question_text,
      q.question_type,
      q.suggestion_text,
      q.eu_ai_act_article
    FROM post_market_monitoring_responses r
    JOIN post_market_monitoring_questions q ON r.question_id = q.id AND q.organization_id = :organizationId
    WHERE r.organization_id = :organizationId AND r.cycle_id = :cycleId AND r.is_flagged = true
    ORDER BY q.display_order ASC;`,
    { replacements: { cycleId, organizationId } },
  )) as [IPMMResponse[], number];

  return result[0];
};

// ============================================================================
// Report Queries
// ============================================================================

export const createPMMReportQuery = async (
  cycleId: number,
  contextSnapshot: IPMMContextSnapshot,
  fileId: number | null,
  userId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<IPMMReport> => {
  const result = (await sequelize.query(
    `INSERT INTO post_market_monitoring_reports (
      organization_id, cycle_id, file_id, context_snapshot, generated_by
    ) VALUES (
      :organizationId, :cycle_id, :file_id, :context_snapshot, :generated_by
    ) RETURNING *;`,
    {
      replacements: {
        organizationId,
        cycle_id: cycleId,
        file_id: fileId,
        context_snapshot: JSON.stringify(contextSnapshot),
        generated_by: userId,
      },
      transaction,
    },
  )) as [IPMMReport[], number];

  return result[0][0];
};

export const getPMMReportByCycleIdQuery = async (
  cycleId: number,
  organizationId: number,
): Promise<IPMMReport | null> => {
  const result = (await sequelize.query(
    `SELECT r.*, f.filename as file_name
     FROM post_market_monitoring_reports r
     LEFT JOIN files f ON r.file_id = f.id AND f.organization_id = :organizationId
     WHERE r.organization_id = :organizationId AND r.cycle_id = :cycleId;`,
    { replacements: { cycleId, organizationId } },
  )) as [IPMMReport[], number];

  return result[0][0] || null;
};

export const getPMMReportsQuery = async (
  filters: {
    projectId?: number;
    startDate?: string;
    endDate?: string;
    completedBy?: number;
    flaggedOnly?: boolean;
    page?: number;
    limit?: number;
  },
  organizationId: number,
  viewer: { userId: number; role: string },
): Promise<{ reports: any[]; total: number }> => {
  const page = filters.page || 1;
  const limit = filters.limit || 10;
  const offset = (page - 1) * limit;

  // Only reports of use cases the viewer's use case list shows, and of
  // cycles the viewer is the stakeholder of (who may download that report).
  const visibility = projectVisibilitySql("vp", viewer);
  const whereClauses: string[] = [
    "r.organization_id = :organizationId",
    `(EXISTS (SELECT 1 FROM projects vp
               WHERE vp.organization_id = :organizationId AND vp.id = cfg.project_id${visibility.sql})
      OR c.assigned_stakeholder_id = :reportViewerId)`,
  ];
  const replacements: Record<string, any> = {
    limit,
    offset,
    organizationId,
    reportViewerId: viewer.userId,
    ...visibility.replacements,
  };

  if (filters.projectId) {
    whereClauses.push("cfg.project_id = :projectId");
    replacements.projectId = filters.projectId;
  }
  if (filters.startDate) {
    whereClauses.push("r.generated_at >= :startDate");
    replacements.startDate = filters.startDate;
  }
  if (filters.endDate) {
    whereClauses.push("r.generated_at <= :endDate");
    replacements.endDate = filters.endDate;
  }
  if (filters.completedBy) {
    whereClauses.push("c.completed_by = :completedBy");
    replacements.completedBy = filters.completedBy;
  }
  if (filters.flaggedOnly) {
    whereClauses.push(
      `(SELECT COUNT(*) FROM post_market_monitoring_responses resp WHERE resp.organization_id = :organizationId AND resp.cycle_id = c.id AND resp.is_flagged = true) > 0`,
    );
  }

  const whereClause = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

  const countResult = (await sequelize.query(
    `SELECT COUNT(*) as total
     FROM post_market_monitoring_reports r
     JOIN post_market_monitoring_cycles c ON r.cycle_id = c.id AND c.organization_id = :organizationId
     JOIN post_market_monitoring_configs cfg ON c.config_id = cfg.id AND cfg.organization_id = :organizationId
     ${whereClause};`,
    { replacements },
  )) as [{ total: string }[], number];

  const total = parseInt(countResult[0][0].total, 10);

  const result = (await sequelize.query(
    `SELECT
      r.*,
      c.cycle_number,
      c.completed_at,
      c.completed_by,
      cfg.project_id,
      p.project_title,
      u.name as completed_by_name,
      f.filename as file_name,
      (SELECT COUNT(*) FROM post_market_monitoring_responses resp WHERE resp.organization_id = :organizationId AND resp.cycle_id = c.id AND resp.is_flagged = true) > 0 as has_flagged_concerns
     FROM post_market_monitoring_reports r
     JOIN post_market_monitoring_cycles c ON r.cycle_id = c.id AND c.organization_id = :organizationId
     JOIN post_market_monitoring_configs cfg ON c.config_id = cfg.id AND cfg.organization_id = :organizationId
     LEFT JOIN projects p ON cfg.project_id = p.id AND p.organization_id = :organizationId
     LEFT JOIN users u ON c.completed_by = u.id
     LEFT JOIN files f ON r.file_id = f.id AND f.organization_id = :organizationId
     ${whereClause}
     ORDER BY r.generated_at DESC
     LIMIT :limit OFFSET :offset;`,
    { replacements },
  )) as [any[], number];

  return { reports: result[0], total };
};

// ============================================================================
// Context Snapshot Queries
// ============================================================================

export const getContextSnapshotQuery = async (
  projectId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<IPMMContextSnapshot> => {
  // Get project details
  const projectResult = (await sequelize.query(
    `SELECT project_title, status FROM projects WHERE organization_id = :organizationId AND id = :projectId;`,
    { replacements: { projectId, organizationId }, transaction },
  )) as [{ project_title: string; status: string }[], number];

  const project = projectResult[0][0] || { project_title: "", status: "" };

  // Get risk counts
  const riskResult = (await sequelize.query(
    `SELECT
      COUNT(DISTINCT r.id) AS total,
      COUNT(DISTINCT r.id) FILTER (WHERE ${riskLevelRankSql(effectiveRiskLevelSql("r"))} >= 4) AS high_count,
      COUNT(DISTINCT r.id) FILTER (WHERE ${riskLevelRankSql(effectiveRiskLevelSql("r"))} = 3) AS medium_count,
      COUNT(DISTINCT r.id) FILTER (WHERE ${riskLevelRankSql(effectiveRiskLevelSql("r"))} <= 2) AS low_count
     FROM risks r
     JOIN projects_risks pr ON pr.risk_id = r.id AND pr.organization_id = :organizationId
     WHERE r.organization_id = :organizationId
       AND r.is_deleted = false
       AND pr.project_id = :projectId;`,
    { replacements: { projectId, organizationId }, transaction },
  )) as [{ total: string; high_count: string; medium_count: string; low_count: string }[], number];

  const risks = riskResult[0][0] || {
    total: "0",
    high_count: "0",
    medium_count: "0",
    low_count: "0",
  };

  // Models linked to the use case. model_inventories has no project_id: links
  // live in model_inventories_projects_frameworks. Only rows without a
  // framework are direct use case links; framework rows carry no use case.
  const modelResult = (await sequelize.query(
    `SELECT COUNT(DISTINCT mi.id) as total
     FROM model_inventories mi
     JOIN model_inventories_projects_frameworks mpf
       ON mpf.model_inventory_id = mi.id AND mpf.organization_id = :organizationId
     WHERE mi.organization_id = :organizationId
       AND mpf.project_id = :projectId
       AND mpf.framework_id IS NULL;`,
    { replacements: { projectId, organizationId }, transaction },
  )) as [{ total: string }[], number];

  const models = parseInt(modelResult[0][0]?.total || "0", 10);

  // Live risks of those models
  const modelRiskResult = (await sequelize.query(
    `SELECT COUNT(DISTINCT mr.id) as total
     FROM model_risks mr
     JOIN model_inventories_projects_frameworks mpf
       ON mpf.model_inventory_id = mr.model_id AND mpf.organization_id = :organizationId
     WHERE mr.organization_id = :organizationId
       AND mr.is_deleted = false
       AND mpf.project_id = :projectId
       AND mpf.framework_id IS NULL;`,
    { replacements: { projectId, organizationId }, transaction },
  )) as [{ total: string }[], number];

  const modelRisks = parseInt(modelRiskResult[0][0]?.total || "0", 10);

  // Get vendor counts
  const vendorResult = (await sequelize.query(
    `SELECT COUNT(DISTINCT v.id) as total
     FROM vendors v
     JOIN vendors_projects vp ON v.id = vp.vendor_id AND vp.organization_id = :organizationId
     WHERE v.organization_id = :organizationId AND vp.project_id = :projectId;`,
    { replacements: { projectId, organizationId }, transaction },
  )) as [{ total: string }[], number];

  const vendors = parseInt(vendorResult[0][0]?.total || "0", 10);

  // Live risks of the use case's vendors
  const vendorRiskResult = (await sequelize.query(
    `SELECT COUNT(DISTINCT vr.id) as total
     FROM vendorrisks vr
     JOIN vendors v ON vr.vendor_id = v.id AND v.organization_id = :organizationId
     JOIN vendors_projects vp ON v.id = vp.vendor_id AND vp.organization_id = :organizationId
     WHERE vr.organization_id = :organizationId
       AND vr.is_deleted = false
       AND vp.project_id = :projectId;`,
    { replacements: { projectId, organizationId }, transaction },
  )) as [{ total: string }[], number];

  const vendorRisks = parseInt(vendorRiskResult[0][0]?.total || "0", 10);

  return {
    use_case_title: project.project_title,
    use_case_status: project.status,
    risks_count: parseInt(risks.total, 10),
    high_risk_count: parseInt(risks.high_count, 10),
    medium_risk_count: parseInt(risks.medium_count, 10),
    low_risk_count: parseInt(risks.low_count, 10),
    models_count: models,
    model_risks_count: modelRisks,
    vendors_count: vendors,
    vendor_risks_count: vendorRisks,
    captured_at: new Date(),
  };
};

// ============================================================================
// Stakeholder Queries
// ============================================================================

export const getAssignedStakeholderQuery = async (
  projectId: number,
  organizationId: number,
): Promise<{ id: number; name: string; email: string } | null> => {
  // First try to get an assigned stakeholder from project members
  const result = (await sequelize.query(
    `SELECT u.id, u.name, u.email
     FROM users u
     JOIN projects_members pm ON u.id = pm.user_id AND pm.organization_id = :organizationId
     JOIN organization_members om ON om.user_id = u.id AND om.organization_id = :organizationId
     WHERE pm.project_id = :projectId
     ORDER BY pm.user_id ASC
     LIMIT 1;`,
    { replacements: { projectId, organizationId } },
  )) as [{ id: number; name: string; email: string }[], number];

  if (result[0].length > 0) {
    return result[0][0];
  }

  // Fallback to project owner
  const ownerResult = (await sequelize.query(
    `SELECT u.id, u.name, u.email
     FROM users u
     JOIN projects p ON u.id = p.owner AND p.organization_id = :organizationId
     JOIN organization_members om ON om.user_id = u.id AND om.organization_id = :organizationId
     WHERE p.id = :projectId;`,
    { replacements: { projectId, organizationId } },
  )) as [{ id: number; name: string; email: string }[], number];

  return ownerResult[0][0] || null;
};

export const getProjectStakeholdersQuery = async (
  projectId: number,
  organizationId: number,
): Promise<Array<{ id: number; name: string; email: string }>> => {
  const result = (await sequelize.query(
    `SELECT DISTINCT u.id, u.name, u.email
     FROM users u
     LEFT JOIN projects_members pm ON u.id = pm.user_id AND pm.organization_id = :organizationId AND pm.project_id = :projectId
     LEFT JOIN projects p ON u.id = p.owner AND p.organization_id = :organizationId AND p.id = :projectId
     WHERE pm.project_id = :projectId OR p.id = :projectId;`,
    { replacements: { projectId, organizationId } },
  )) as [{ id: number; name: string; email: string }[], number];

  return result[0];
};

// ============================================================================
// Deactivation Queries
// ============================================================================

export const deactivateConfigForProjectQuery = async (
  projectId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE post_market_monitoring_configs
     SET is_active = false, updated_at = NOW()
     WHERE organization_id = :organizationId AND project_id = :projectId;`,
    { replacements: { projectId, organizationId }, transaction },
  );
};

export const cancelPendingCyclesForConfigQuery = async (
  configId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `UPDATE post_market_monitoring_cycles
     SET status = 'completed', completed_at = NOW()
     WHERE organization_id = :organizationId AND config_id = :configId AND status IN ('pending', 'in_progress');`,
    { replacements: { configId, organizationId }, transaction },
  );
};

// ============================================================================
// Notification Lookups
// ============================================================================

/**
 * The configuration's escalation contact, who receives the escalation and
 * flagged-concern emails. Null when none is set, or when that user is no
 * longer a member of the organization.
 */
export const getPMMEscalationContactQuery = async (
  configId: number,
  organizationId: number,
): Promise<{ id: number; name: string; surname: string; email: string } | null> => {
  const result = (await sequelize.query(
    `SELECT u.id, u.name, u.surname, u.email
     FROM post_market_monitoring_configs c
     JOIN users u ON u.id = c.escalation_contact_id
     JOIN organization_members om ON om.user_id = u.id AND om.organization_id = :organizationId
     WHERE c.organization_id = :organizationId AND c.id = :configId;`,
    { replacements: { configId, organizationId } },
  )) as [{ id: number; name: string; surname: string; email: string }[], number];

  return result[0][0] || null;
};

/** Text and type of the given questions of one organization. */
export const getPMMQuestionsByIdsQuery = async (
  questionIds: number[],
  organizationId: number,
): Promise<
  Array<Pick<IPMMQuestion, "id" | "question_text" | "question_type" | "display_order">>
> => {
  if (questionIds.length === 0) return [];
  const result = (await sequelize.query(
    `SELECT id, question_text, question_type, display_order
     FROM post_market_monitoring_questions
     WHERE organization_id = :organizationId AND id IN (:questionIds)
     ORDER BY display_order ASC;`,
    { replacements: { questionIds, organizationId } },
  )) as [
    Array<Pick<IPMMQuestion, "id" | "question_text" | "question_type" | "display_order">>,
    number,
  ];

  return result[0];
};
