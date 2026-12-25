/**
 * Post-market monitoring against a real database:
 * - creating a configuration makes it active, so the hourly scheduler picks
 *   it up (the column defaults to FALSE and the scheduler reads only active
 *   configurations)
 * - seeded default questions are system defaults and cannot be deleted
 * - saving answers moves only a pending cycle to in progress
 * - the initial email is recorded on the cycle, and reads report overdue
 * - the escalation contact lookup stays inside the organization
 */
jest.setTimeout(60000);

import { QueryTypes } from "sequelize";
import { cleanupDatabase } from "./helpers";
import { sequelize } from "../../database/db";
import { seedTwoTenantContexts } from "./tenant-isolation/tenantIsolation.harness";
import { createTestProject } from "../factories";
import {
  addPMMQuestionQuery,
  createPMMConfigQuery,
  deletePMMConfigQuery,
  deletePMMQuestionQuery,
  getActiveConfigsForNotificationHourQuery,
  getCycleByIdQuery,
  getPendingCyclesForProcessingQuery,
  getPMMEscalationContactQuery,
  markCycleInitialNotificationSentQuery,
  markCycleInProgressQuery,
  savePMMResponsesQuery,
} from "../../utils/postMarketMonitoring.utils";
import { flagPMMConcern } from "../../services/postMarketMonitoring/pmmFlagConcern";
import { createPMMConfigWithDefaults } from "../../services/postMarketMonitoring/pmmConfigCreate";

afterEach(async () => {
  await cleanupDatabase();
});

const insertCycle = async (
  orgId: number,
  configId: number,
  status: string,
  dueInterval: string,
): Promise<number> => {
  const rows = await sequelize.query<{ id: number }>(
    `INSERT INTO post_market_monitoring_cycles (organization_id, config_id, cycle_number, status, due_at)
     VALUES (:orgId, :configId, 1, :status, NOW() + CAST(:dueInterval AS INTERVAL)) RETURNING id`,
    { replacements: { orgId, configId, status, dueInterval }, type: QueryTypes.SELECT },
  );
  return rows[0].id;
};

const cycleStatus = async (cycleId: number): Promise<string> => {
  const rows = await sequelize.query<{ status: string }>(
    `SELECT status FROM post_market_monitoring_cycles WHERE id = :cycleId`,
    { replacements: { cycleId }, type: QueryTypes.SELECT },
  );
  return rows[0].status;
};

describe("post-market monitoring activation", () => {
  it("creates an active configuration that the scheduler reads", async () => {
    const { owner } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);

    const config = await createPMMConfigQuery(
      { project_id: projectId, notification_hour: 9 },
      owner.userId,
      owner.orgId,
    );

    expect(config.is_active).toBe(true);
    const due = await getActiveConfigsForNotificationHourQuery(9, owner.orgId);
    expect(due.map((c) => c.id)).toEqual([config.id]);
  });

  it("keeps seeded default questions and deletes others", async () => {
    const { owner } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const config = await createPMMConfigQuery({ project_id: projectId }, owner.userId, owner.orgId);
    const base = { config_id: config.id!, question_type: "yes_no" as const };

    const seeded = await addPMMQuestionQuery(
      { ...base, question_text: "Seeded" },
      owner.orgId,
      undefined,
      true,
    );
    const custom = await addPMMQuestionQuery({ ...base, question_text: "Custom" }, owner.orgId);

    expect(seeded.is_system_default).toBe(true);
    expect(custom.is_system_default).toBe(false);
    expect(await deletePMMQuestionQuery(seeded.id!, owner.orgId)).toBe(false);
    expect(await deletePMMQuestionQuery(custom.id!, owner.orgId)).toBe(true);
  });

  it("reports a deleted configuration, and only in its organization", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const config = await createPMMConfigQuery({ project_id: projectId }, owner.userId, owner.orgId);

    expect(await deletePMMConfigQuery(config.id!, attacker.orgId)).toBe(false);
    expect(await deletePMMConfigQuery(config.id!, owner.orgId)).toBe(true);
  });

  it("marks questions seeded before the fix as system defaults (migration)", async () => {
    // The backfill migration has already run on this database; it matches on
    // the exact seeded text, so check it against a row written the old way.
    const { owner } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const config = await createPMMConfigQuery({ project_id: projectId }, owner.userId, owner.orgId);
    const oldRow = await addPMMQuestionQuery(
      {
        config_id: config.id!,
        question_type: "yes_no",
        question_text: "Are all required technical documentation and logs up to date?",
      },
      owner.orgId,
    );
    expect(oldRow.is_system_default).toBe(false);

    const migration = require("../../database/migrations/20261128204220-pmm-mark-seeded-default-questions.js");
    await migration.up({ sequelize });

    const rows = await sequelize.query<{ is_system_default: boolean }>(
      `SELECT is_system_default FROM post_market_monitoring_questions WHERE id = :id`,
      { replacements: { id: oldRow.id }, type: QueryTypes.SELECT },
    );
    expect(rows[0].is_system_default).toBe(true);
  });

  it("moves a pending cycle to in progress and leaves escalated and completed ones", async () => {
    const { owner } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const config = await createPMMConfigQuery({ project_id: projectId }, owner.userId, owner.orgId);
    const pending = await insertCycle(owner.orgId, config.id!, "pending", "7 days");
    const escalated = await insertCycle(owner.orgId, config.id!, "escalated", "-8 days");
    const completed = await insertCycle(owner.orgId, config.id!, "completed", "7 days");

    for (const id of [pending, escalated, completed]) {
      await markCycleInProgressQuery(id, owner.orgId);
    }

    expect(await cycleStatus(pending)).toBe("in_progress");
    expect(await cycleStatus(escalated)).toBe("escalated");
    expect(await cycleStatus(completed)).toBe("completed");
  });

  it("does not move another organization's cycle", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const config = await createPMMConfigQuery({ project_id: projectId }, owner.userId, owner.orgId);
    const cycleId = await insertCycle(owner.orgId, config.id!, "pending", "7 days");

    await markCycleInProgressQuery(cycleId, attacker.orgId);
    await markCycleInitialNotificationSentQuery(cycleId, attacker.orgId);

    expect(await cycleStatus(cycleId)).toBe("pending");
    const [cycle] = await getPendingCyclesForProcessingQuery(owner.orgId);
    expect(cycle.initial_notification_sent_at).toBeNull();
  });

  it("records the initial email and reports an overdue cycle", async () => {
    const { owner } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const config = await createPMMConfigQuery({ project_id: projectId }, owner.userId, owner.orgId);
    const cycleId = await insertCycle(owner.orgId, config.id!, "pending", "-1 day");

    let [pending] = await getPendingCyclesForProcessingQuery(owner.orgId);
    expect(pending.initial_notification_sent_at).toBeNull();

    await markCycleInitialNotificationSentQuery(cycleId, owner.orgId);
    [pending] = await getPendingCyclesForProcessingQuery(owner.orgId);
    expect(pending.initial_notification_sent_at).not.toBeNull();

    expect((await getCycleByIdQuery(cycleId, owner.orgId))?.is_overdue).toBe(true);
  });

  it("flags a question through the shared flag path, keeping the saved answer", async () => {
    // The advisor's flag tool now uses this path; its old UPDATE named
    // columns (flag_reason, flagged_at) that the table does not have.
    const { owner, attacker } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const config = await createPMMConfigQuery({ project_id: projectId }, owner.userId, owner.orgId);
    const question = await addPMMQuestionQuery(
      { config_id: config.id!, question_type: "yes_no", question_text: "Still accurate?" },
      owner.orgId,
    );
    const cycleId = await insertCycle(owner.orgId, config.id!, "pending", "7 days");
    await sequelize.query(
      `INSERT INTO post_market_monitoring_responses (organization_id, cycle_id, question_id, response_value)
       VALUES (:orgId, :cycleId, :questionId, 'true')`,
      { replacements: { orgId: owner.orgId, cycleId, questionId: question.id } },
    );

    // Another organization cannot flag it.
    expect(
      await flagPMMConcern({
        cycleId,
        questionId: question.id!,
        userId: attacker.userId,
        organizationId: attacker.orgId,
      }),
    ).toEqual({ status: "cycle_not_found" });

    const first = await flagPMMConcern({
      cycleId,
      questionId: question.id!,
      concernText: "Drift",
      userId: owner.userId,
      organizationId: owner.orgId,
    });
    const again = await flagPMMConcern({
      cycleId,
      questionId: question.id!,
      userId: owner.userId,
      organizationId: owner.orgId,
    });

    // No escalation contact is set, so nothing is emailed; the reason is still kept.
    expect(first).toEqual({ status: "flagged", newlyFlagged: true, email: "no_contact" });
    expect(again).toEqual({ status: "flagged", newlyFlagged: false, email: "nothing_new" });
    const rows = await sequelize.query<{
      response_value: unknown;
      is_flagged: boolean;
      flag_reason: string | null;
    }>(
      `SELECT response_value, is_flagged, flag_reason FROM post_market_monitoring_responses WHERE cycle_id = :cycleId`,
      { replacements: { cycleId }, type: QueryTypes.SELECT },
    );
    // The second flag gave no reason, so the first one is kept.
    expect(rows).toEqual([{ response_value: true, is_flagged: true, flag_reason: "Drift" }]);
    expect(await cycleStatus(cycleId)).toBe("in_progress");
  });

  it("emails a flag once when two flags of the same question race", async () => {
    const { owner } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const config = await createPMMConfigQuery({ project_id: projectId }, owner.userId, owner.orgId);
    const question = await addPMMQuestionQuery(
      { config_id: config.id!, question_type: "yes_no", question_text: "Race?" },
      owner.orgId,
    );
    const cycleId = await insertCycle(owner.orgId, config.id!, "pending", "7 days");

    const results = await Promise.all(
      [1, 2, 3].map(() =>
        flagPMMConcern({
          cycleId,
          questionId: question.id!,
          userId: owner.userId,
          organizationId: owner.orgId,
        }),
      ),
    );

    const newly = results.filter((r) => r.status === "flagged" && r.newlyFlagged);
    expect(newly).toHaveLength(1);
  });

  it("keeps a stored flag when a save leaves it out, and clears flag and reason on unflag", async () => {
    const { owner } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const config = await createPMMConfigQuery({ project_id: projectId }, owner.userId, owner.orgId);
    const question = await addPMMQuestionQuery(
      { config_id: config.id!, question_type: "yes_no", question_text: "Kept?" },
      owner.orgId,
    );
    const cycleId = await insertCycle(owner.orgId, config.id!, "pending", "7 days");
    const stored = async () =>
      (
        await sequelize.query<{ is_flagged: boolean; flag_reason: string | null }>(
          `SELECT is_flagged, flag_reason FROM post_market_monitoring_responses WHERE cycle_id = :cycleId`,
          { replacements: { cycleId }, type: QueryTypes.SELECT },
        )
      )[0];

    await savePMMResponsesQuery(
      cycleId,
      [{ question_id: question.id!, response_value: false, is_flagged: true, flag_reason: "Why" }],
      owner.orgId,
    );
    await savePMMResponsesQuery(
      cycleId,
      [{ question_id: question.id!, response_value: true }],
      owner.orgId,
    );
    expect(await stored()).toEqual({ is_flagged: true, flag_reason: "Why" });

    await savePMMResponsesQuery(
      cycleId,
      [{ question_id: question.id!, response_value: true, is_flagged: false }],
      owner.orgId,
    );
    expect(await stored()).toEqual({ is_flagged: false, flag_reason: null });
  });

  it("creates a config with its seven default questions through the shared path", async () => {
    const { owner } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);

    const result = await createPMMConfigWithDefaults(
      { project_id: projectId },
      owner.userId,
      owner.orgId,
    );

    expect(result.status).toBe("created");
    const config = (result as { config: { id: number; is_active: boolean } }).config;
    expect(config.is_active).toBe(true);
    const rows = await sequelize.query<{ is_system_default: boolean }>(
      `SELECT is_system_default FROM post_market_monitoring_questions WHERE config_id = :configId`,
      { replacements: { configId: config.id }, type: QueryTypes.SELECT },
    );
    expect(rows).toHaveLength(7);
    expect(rows.every((r) => r.is_system_default)).toBe(true);
  });

  it("finds the escalation contact only when they belong to the organization", async () => {
    const { owner, attacker } = await seedTwoTenantContexts();
    const projectId = await createTestProject(owner.orgId, owner.userId);
    const ours = await createPMMConfigQuery(
      { project_id: projectId, escalation_contact_id: owner.userId },
      owner.userId,
      owner.orgId,
    );
    const otherProject = await createTestProject(owner.orgId, owner.userId);
    const foreignContact = await createPMMConfigQuery(
      { project_id: otherProject },
      owner.userId,
      owner.orgId,
    );
    // A contact stored before writes checked membership.
    await sequelize.query(
      `UPDATE post_market_monitoring_configs SET escalation_contact_id = :userId WHERE id = :id`,
      { replacements: { userId: attacker.userId, id: foreignContact.id } },
    );

    expect((await getPMMEscalationContactQuery(ours.id!, owner.orgId))?.id).toBe(owner.userId);
    expect(await getPMMEscalationContactQuery(ours.id!, attacker.orgId)).toBeNull();
    expect(await getPMMEscalationContactQuery(foreignContact.id!, owner.orgId)).toBeNull();
  });
});
