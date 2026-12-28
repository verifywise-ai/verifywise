jest.setTimeout(120000);

/**
 * A Shadow AI alert rule created by the advisor tool is one the evaluator can
 * run: it is loaded with its threshold and its recipient, it fires, and the
 * recipient gets the notification and the email, without the person's address.
 */

import { sequelize } from "../../database/db";
import redisClient from "../../database/redis";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { getActiveRulesQuery } from "../../utils/shadowAiRules.utils";
import { evaluateRulesForBatch } from "../../services/shadowAiAlertNotification.service";
import { notificationService } from "../../services/notificationService";
import "../../advisor/functions/shadowAiFunctions";
import { writeToolExecutors } from "../../advisor/confirmation/createWriteTool";

afterEach(async () => {
  jest.restoreAllMocks();
  await cleanupDatabase();
});

const email = (tag: string) => `${tag}-${Date.now()}@shadow.test`;
const execute = (params: object, org: number) =>
  writeToolExecutors.get("agent_create_shadow_ai_alert_rule")!(params as never, org);

describe("Shadow AI alert rule from the advisor", () => {
  it("is loaded by the evaluator with its threshold and recipient", async () => {
    const org = await createTestOrganization();
    const approver = await createTestUser(org, 1, email("approver"), "Password123!");
    const requester = await createTestUser(org, 3, email("requester"), "Password123!");

    const result = (await execute(
      {
        name: "Heavy use",
        condition: "usage_threshold_exceeded",
        threshold: 500,
        _userId: approver,
        _requesterId: requester,
      },
      org,
    )) as { id: number };

    const [rule] = await getActiveRulesQuery(org);
    expect(rule).toMatchObject({
      id: result.id,
      trigger_type: "usage_threshold_exceeded",
      trigger_config: { event_count_threshold: 500 },
      actions: [{ type: "send_alert" }],
      created_by: requester,
      notification_user_ids: [requester],
    });
    const [rows] = await sequelize.query(
      `SELECT user_id FROM shadow_ai_rule_notifications WHERE organization_id = :org`,
      { replacements: { org } },
    );
    expect(rows).toEqual([{ user_id: requester }]);
  });

  it("notifies the requester in the app and by email, without naming the person", async () => {
    jest.spyOn(redisClient, "publish").mockResolvedValue(1);
    const mail = jest
      .spyOn(notificationService, "sendEmailWithTemplate")
      .mockResolvedValue(undefined as never);
    const org = await createTestOrganization();
    const requester = await createTestUser(org, 3, email("requester"), "Password123!");
    await execute(
      { name: "New people", condition: "new_user_detected", _requesterId: requester },
      org,
    );

    await evaluateRulesForBatch(org, {
      newToolIds: new Set(),
      newToolNames: new Map(),
      toolEventCounts: new Map(),
      userDepartments: new Map([["person@corp.test", "Finance"]]),
      toolEmails: new Map(),
      blockedAttempts: [],
      allDepartments: new Set(["Finance"]),
      allEmails: new Set(["person@corp.test"]),
      firstEventId: 1,
    });

    const [notices] = (await sequelize.query(
      `SELECT user_id, type, entity_type, message FROM notifications WHERE organization_id = :org`,
      { replacements: { org } },
    )) as [{ message: string }[], unknown];
    expect(notices).toEqual([
      {
        user_id: requester,
        type: "shadow_ai_alert",
        entity_type: "shadow_ai_tool",
        message: "A new user was detected using AI tools in Finance.",
      },
    ]);
    expect(mail).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mail.mock.calls)).not.toContain("person@corp.test");
  });
});
