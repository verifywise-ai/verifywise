import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../utils/userPermission.utils", () => ({
  userHasPermission: jest.fn(),
}));
jest.mock("../../../utils/shadowAiInsights.utils", () => ({
  getUserActivityQuery: jest.fn(),
}));
jest.mock("../../../utils/shadowAiTools.utils", () => ({
  getToolByIdQuery: jest.fn(),
  getToolDepartmentsQuery: jest.fn(),
  getToolTopUsersQuery: jest.fn(),
}));
jest.mock("../../../utils/shadowAiRules.utils", () => ({
  ...(jest.requireActual("../../../utils/shadowAiRules.utils") as object),
  getAlertHistoryQuery: jest.fn(),
}));
jest.mock("../../../database/db", () => ({
  sequelize: { transaction: jest.fn(), query: jest.fn() },
}));

import { userHasPermission } from "../../../utils/userPermission.utils";
import { getUserActivityQuery } from "../../../utils/shadowAiInsights.utils";
import {
  getToolByIdQuery,
  getToolDepartmentsQuery,
  getToolTopUsersQuery,
} from "../../../utils/shadowAiTools.utils";
import { getAlertHistoryQuery } from "../../../utils/shadowAiRules.utils";
import { availableShadowAiTools } from "../../functions/shadowAiFunctions";

type AsyncMock = jest.Mock<(...args: any[]) => Promise<any>>;
const may = userHasPermission as unknown as AsyncMock;
const activity = getUserActivityQuery as unknown as AsyncMock;
const byId = getToolByIdQuery as unknown as AsyncMock;
const departments = getToolDepartmentsQuery as unknown as AsyncMock;
const topUsers = getToolTopUsersQuery as unknown as AsyncMock;
const history = getAlertHistoryQuery as unknown as AsyncMock;

const row = { user_email: "a@x.test", total_prompts: 3 };
const call = (name: string, params: Record<string, unknown>) =>
  availableShadowAiTools[name]({ ...params, _userId: 9 }, 4);

describe("Shadow AI advisor tools and per-person usage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    activity.mockResolvedValue({ users: [row], total: 1 });
    byId.mockResolvedValue({ id: 1, name: "ChatGPT" });
    departments.mockResolvedValue([{ department: "HR", user_count: 1, event_count: 3 }]);
    topUsers.mockResolvedValue([{ user_email: "a@x.test", event_count: 3 }]);
    history.mockResolvedValue({
      total: 2,
      alerts: [
        { id: 1, trigger_data: { user_email: "a@x.test", tool_name: "ChatGPT" } },
        { id: 2, trigger_data: { first_user: "b@x.test", tool_name: "Cursor" } },
      ],
    });
  });

  it("asks for organization.admin of the chatting user", async () => {
    may.mockResolvedValue(true);
    await call("get_shadow_ai_user_activity", { user_id: "a@x.test" });
    expect(may).toHaveBeenCalledWith(4, 9, "organization.admin");
  });

  it("tells a user without it nothing about anyone", async () => {
    may.mockResolvedValue(false);

    expect(await call("get_shadow_ai_user_activity", { user_id: "a@x.test" })).toEqual({
      message: "Your role does not allow viewing Shadow AI user activity",
    });
    expect(activity).not.toHaveBeenCalled();

    expect(await call("get_shadow_ai_tool_detail", { tool_id: 1 })).toMatchObject({
      name: "ChatGPT",
      departments: [{ department: "HR" }],
      top_users: [],
    });
    expect(topUsers).not.toHaveBeenCalled();

    expect(await call("get_shadow_ai_alert_history", {})).toEqual({
      total: 2,
      alerts: [
        { id: 1, trigger_data: { tool_name: "ChatGPT" } },
        { id: 2, trigger_data: { tool_name: "Cursor" } },
      ],
    });
  });

  it("answers in full for a user who has it", async () => {
    may.mockResolvedValue(true);

    expect(await call("get_shadow_ai_user_activity", { user_id: "A@x.test" })).toEqual(row);
    expect(await call("get_shadow_ai_tool_detail", { tool_id: 1 })).toMatchObject({
      top_users: [{ user_email: "a@x.test" }],
    });
    expect((await call("get_shadow_ai_alert_history", {})).alerts[0].trigger_data).toEqual({
      user_email: "a@x.test",
      tool_name: "ChatGPT",
    });
  });
});
