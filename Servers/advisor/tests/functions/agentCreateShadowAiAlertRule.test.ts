import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../utils/shadowAiRules.utils", () => ({
  createRuleQuery: jest.fn(),
}));
jest.mock("../../../database/db", () => ({
  sequelize: { transaction: jest.fn(), query: jest.fn() },
}));
jest.mock("../../approval/approvalGateway", () => ({
  submitForApproval: jest.fn(),
}));
jest.mock("../../../utils/userPermission.utils", () => ({
  getUserRoleInOrganization: jest.fn(async () => ({ name: "Editor" })),
  userHasPermission: jest.fn(),
}));

import { createRuleQuery } from "../../../utils/shadowAiRules.utils";
import { submitForApproval } from "../../approval/approvalGateway";
import { availableShadowAiTools } from "../../functions/shadowAiFunctions";
import { writeToolExecutors } from "../../confirmation/createWriteTool";

type AsyncMock = jest.Mock<(...args: any[]) => Promise<any>>;
const create = createRuleQuery as unknown as AsyncMock;
const submit = submitForApproval as unknown as AsyncMock;
const NAME = "agent_create_shadow_ai_alert_rule";

describe("agent_create_shadow_ai_alert_rule", () => {
  const execute = writeToolExecutors.get(NAME)!;
  // Run by an approver (21) for the user who asked (9).
  const run = (params: Record<string, unknown>) =>
    execute({ name: "Watch", _userId: 21, _requesterId: 9, ...params }, 4) as Promise<any>;

  beforeEach(() => {
    jest.clearAllMocks();
    create.mockResolvedValue({ id: 5, name: "Watch", trigger_type: "x" });
    submit.mockResolvedValue({ outcome: "pending", confirmationResult: { pending: true } });
  });

  it("creates the rule for the requester, who is also notified", async () => {
    const result = await run({ condition: "new_tool_detected" });

    expect(create).toHaveBeenCalledWith(4, {
      name: "Watch",
      description: "Auto-created rule: Watch",
      is_active: true,
      trigger_type: "new_tool_detected",
      trigger_config: {},
      actions: [{ type: "send_alert" }],
      cooldown_minutes: 1440,
      created_by: 9,
      notification_user_ids: [9],
    });
    expect(result).toMatchObject({ id: 5, message: "Alert rule created successfully" });
  });

  it.each([
    ["usage_threshold_exceeded", 500, { event_count_threshold: 500 }],
    ["usage_threshold_exceeded", "500", { event_count_threshold: 500 }],
    ["usage_threshold_exceeded", undefined, { event_count_threshold: 100 }],
    ["risk_score_exceeded", 40, { risk_score_min: 40 }],
    ["risk_score_exceeded", undefined, { risk_score_min: 70 }],
  ])(
    "stores %s threshold %p where the evaluator reads it",
    async (condition, threshold, config) => {
      await run({ condition, ...(threshold === undefined ? {} : { threshold }) });
      expect(create.mock.calls[0][1].trigger_config).toEqual(config);
    },
  );

  it("stores the departments of a sensitive department rule", async () => {
    await run({ condition: "sensitive_department", departments: [" HR ", "", "Legal", 3] });
    expect(create.mock.calls[0][1].trigger_config).toEqual({ departments: ["HR", "Legal"] });
  });

  // An approval asked for before the tool changed still carries this parameter.
  it("ignores notification_channels", async () => {
    await run({ condition: "new_user_detected", notification_channels: ["email"] });
    expect(create.mock.calls[0][1].actions).toEqual([{ type: "send_alert" }]);
  });

  const invalid: [string, Record<string, unknown>, RegExp][] = [
    ["no name", { condition: "new_tool_detected", name: " " }, /name is required/],
    ["a made-up condition", { condition: "high_risk_usage" }, /condition must be one of/],
    ["a zero threshold", { condition: "usage_threshold_exceeded", threshold: 0 }, /whole number/],
    ["a threshold in words", { condition: "usage_threshold_exceeded", threshold: "ten" }, /whole/],
    ["a score above 100", { condition: "risk_score_exceeded", threshold: 101 }, /1 and 100/],
    ["no department", { condition: "sensitive_department" }, /at least one department/],
  ];

  it.each(invalid)("creates nothing with %s", async (_label, params, message) => {
    const result = await run(params);
    expect(result).toEqual({ success: false, message: expect.stringMatching(message) });
    expect(create).not.toHaveBeenCalled();
  });

  it("creates nothing when the requesting user is unknown", async () => {
    const result = (await execute({ name: "Watch", condition: "new_tool_detected" }, 4)) as any;
    expect(result).toEqual({
      success: false,
      message: expect.stringMatching(/requesting user is unknown/),
    });
    expect(create).not.toHaveBeenCalled();
  });

  it.each(invalid)("asks for no approval with %s", async (_label, params, message) => {
    const result = await availableShadowAiTools[NAME]({ name: "Watch", _userId: 9, ...params }, 4);
    expect(result).toEqual({ success: false, message: expect.stringMatching(message) });
    expect(submit).not.toHaveBeenCalled();
  });

  it("asks for approval of a valid rule and says who is notified", async () => {
    await availableShadowAiTools[NAME](
      { name: "Watch", condition: "new_tool_detected", _userId: 9 },
      4,
    );
    expect(submit.mock.calls[0][0].description).toBe(
      'Create Shadow AI alert rule "Watch" with condition "new_tool_detected" that notifies the requester',
    );
  });
});
