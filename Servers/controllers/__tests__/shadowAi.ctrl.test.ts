import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../utils/shadowAiInsights.utils", () => ({
  getInsightsSummaryQuery: jest.fn(),
  getToolsByEventsQuery: jest.fn(),
  getToolsByUsersQuery: jest.fn(),
  getUsersByDepartmentQuery: jest.fn(),
  getTrendQuery: jest.fn(),
  getUserActivityQuery: jest.fn(),
  getUserDetailQuery: jest.fn(),
  getDepartmentActivityQuery: jest.fn(),
}));
jest.mock("../../utils/shadowAiTools.utils", () => ({
  getAllToolsQuery: jest.fn(),
  getToolByIdQuery: jest.fn(),
  getToolDepartmentsQuery: jest.fn(),
  getToolTopUsersQuery: jest.fn(),
  updateToolStatusQuery: jest.fn(),
  linkToolToModelInventoryQuery: jest.fn(),
}));
jest.mock("../../services/modelInventory.service", () => ({
  createModelInventoryService: jest.fn<any>().mockResolvedValue({ id: 10 }),
}));
jest.mock("../../services/modelRisk.service", () => ({
  createModelRiskService: jest.fn(),
}));
jest.mock("../../utils/user.utils", () => ({
  getUserByIdQuery: jest.fn(),
}));
jest.mock("../../utils/shadowAiRules.utils", () => ({
  ...(jest.requireActual("../../utils/shadowAiRules.utils") as object),
  getAllRulesQuery: jest.fn(),
  createRuleQuery: jest.fn(),
  updateRuleQuery: jest.fn(),
  deleteRuleQuery: jest.fn(),
  getAlertHistoryQuery: jest.fn(),
}));
jest.mock("../../utils/shadowAiConfig.utils", () => ({
  getSyslogConfigsQuery: jest.fn(),
  createSyslogConfigQuery: jest.fn(),
  updateSyslogConfigQuery: jest.fn(),
  deleteSyslogConfigQuery: jest.fn(),
  regenerateSyslogKeyQuery: jest.fn(),
  getSettingsQuery: jest.fn(),
  lockShadowAiSettings: jest.fn(),
  updateSettingsQuery: jest.fn(),
}));
jest.mock("../../services/shadowAiSyslog/listener", () => ({
  getSyslogListenerState: jest.fn(),
}));
jest.mock("../../services/shadowAiSyslog/sourceCache", () => ({
  invalidateSourceCacheAfterCommit: jest.fn(),
}));
jest.mock("../../services/shadowAiSyslog/config", () => ({
  readSyslogListenerConfig: jest.fn(),
}));
jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn<any>().mockResolvedValue(undefined),
  logFailure: jest.fn<any>().mockResolvedValue(undefined),
}));
jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req: any, error: any) => (error as Error).message),
}));
jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (d: any) => ({ message: "OK", data: d }),
    201: (d: any) => ({ message: "Created", data: d }),
    400: (d: any) => ({ message: "Bad Request", data: d }),
    403: (d: any) => ({ message: "Forbidden", data: d }),
    404: (d: any) => ({ message: "Not Found", data: d }),
    500: (d: any) => ({ message: "Internal Server Error", data: d }),
  },
}));
jest.mock("../../utils/retentionAudit.utils", () => ({
  appendRetentionChangeToLedger: jest.fn<any>().mockResolvedValue(undefined),
  // "Compliance lead" stands for a custom role granted organization.admin.
  canChangeRetentionPeriods: jest.fn(
    async (_orgId: number, role: string) => role === "Compliance lead",
  ),
}));
// Stands for the permission matrix: only the built-in Admin manages the organization.
jest.mock("../../utils/rolePermissions.utils", () => ({
  requestHasPermission: jest.fn(async (req: any) => req.role === "Admin"),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock("../../extensions/model-lifecycle/modelLifecycle.service", () => ({
  canStartLifecycle: jest.fn<any>().mockResolvedValue(true),
  startLifecycleForModel: jest.fn<any>().mockResolvedValue(true),
}));
jest.mock("../../database/db", () => ({
  sequelize: {
    transaction: jest.fn<any>().mockResolvedValue({ commit: jest.fn(), rollback: jest.fn() }),
    query: jest.fn<any>().mockResolvedValue([[]]),
  },
}));

import { sequelize } from "../../database/db";
import {
  canStartLifecycle,
  startLifecycleForModel,
} from "../../extensions/model-lifecycle/modelLifecycle.service";
import { createModelRiskService } from "../../services/modelRisk.service";
import { createModelInventoryService } from "../../services/modelInventory.service";
import { getUserByIdQuery } from "../../utils/user.utils";
import { getSyslogListenerState } from "../../services/shadowAiSyslog/listener";
import { readSyslogListenerConfig } from "../../services/shadowAiSyslog/config";
import { invalidateSourceCacheAfterCommit } from "../../services/shadowAiSyslog/sourceCache";
import { appendRetentionChangeToLedger } from "../../utils/retentionAudit.utils";
import {
  createSyslogConfigQuery,
  deleteSyslogConfigQuery,
  regenerateSyslogKeyQuery,
  getSettingsQuery,
  getSyslogConfigsQuery,
  lockShadowAiSettings,
  updateSettingsQuery,
  updateSyslogConfigQuery,
} from "../../utils/shadowAiConfig.utils";
import {
  getDepartmentActivityQuery,
  getInsightsSummaryQuery,
  getToolsByEventsQuery,
  getToolsByUsersQuery,
  getTrendQuery,
  getUserActivityQuery,
  getUserDetailQuery,
  getUsersByDepartmentQuery,
} from "../../utils/shadowAiInsights.utils";
import {
  createRuleQuery,
  deleteRuleQuery,
  getAlertHistoryQuery,
  getAllRulesQuery,
  updateRuleQuery,
} from "../../utils/shadowAiRules.utils";
import {
  getAllToolsQuery,
  getToolByIdQuery,
  getToolDepartmentsQuery,
  getToolTopUsersQuery,
  linkToolToModelInventoryQuery,
  updateToolStatusQuery,
} from "../../utils/shadowAiTools.utils";
import {
  createRule,
  createSyslogConfig,
  deleteRule,
  deleteSyslogConfig,
  getAlertHistory,
  getDepartmentActivity,
  getInsightsSummary,
  getRules,
  getSettings,
  getSyslogConfigs,
  getSyslogStatus,
  getToolById,
  getTools,
  getToolsByEvents,
  getToolsByUsers,
  getTrend,
  getUserDetail,
  getUsers,
  getUsersByDepartment,
  regenerateSyslogKey,
  startGovernance,
  updateRule,
  updateSettings,
  updateSyslogConfig,
  updateToolStatus,
  describeShadowAiRetentionChanges,
} from "../shadowAi.ctrl";

const mockGetInsightsSummary = getInsightsSummaryQuery as jest.MockedFunction<any>;
const mockGetToolsByEvents = getToolsByEventsQuery as jest.MockedFunction<any>;
const mockGetToolsByUsers = getToolsByUsersQuery as jest.MockedFunction<any>;
const mockGetUsersByDept = getUsersByDepartmentQuery as jest.MockedFunction<any>;
const mockGetTrend = getTrendQuery as jest.MockedFunction<any>;
const mockGetUserActivity = getUserActivityQuery as jest.MockedFunction<any>;
const mockGetUserDetail = getUserDetailQuery as jest.MockedFunction<any>;
const mockGetDeptActivity = getDepartmentActivityQuery as jest.MockedFunction<any>;
const mockGetAllTools = getAllToolsQuery as jest.MockedFunction<any>;
const mockGetToolById = getToolByIdQuery as jest.MockedFunction<any>;
const mockGetToolDepts = getToolDepartmentsQuery as jest.MockedFunction<any>;
const mockGetToolTopUsers = getToolTopUsersQuery as jest.MockedFunction<any>;
const mockUpdateToolStatus = updateToolStatusQuery as jest.MockedFunction<any>;
const mockLinkTool = linkToolToModelInventoryQuery as jest.MockedFunction<any>;
const mockGetAllRules = getAllRulesQuery as jest.MockedFunction<any>;
const mockCreateRule = createRuleQuery as jest.MockedFunction<any>;
const mockUpdateRule = updateRuleQuery as jest.MockedFunction<any>;
const mockDeleteRule = deleteRuleQuery as jest.MockedFunction<any>;
const mockGetAlertHistory = getAlertHistoryQuery as jest.MockedFunction<any>;
const mockGetSyslogConfigs = getSyslogConfigsQuery as jest.MockedFunction<any>;
const mockCreateSyslogConfig = createSyslogConfigQuery as jest.MockedFunction<any>;
const mockUpdateSyslogConfig = updateSyslogConfigQuery as jest.MockedFunction<any>;
const mockDeleteSyslogConfig = deleteSyslogConfigQuery as jest.MockedFunction<any>;
const mockGetSettings = getSettingsQuery as jest.MockedFunction<any>;
const mockLockSettings = lockShadowAiSettings as jest.MockedFunction<any>;
const mockUpdateSettings = updateSettingsQuery as jest.MockedFunction<any>;
const mockSequelizeQuery = sequelize.query as jest.MockedFunction<any>;
const mockTransaction = sequelize.transaction as jest.MockedFunction<any>;

function createReq(overrides?: Record<string, any>): any {
  return {
    userId: 1,
    organizationId: 1,
    role: "Admin",
    t: (k: string) => k,
    body: {},
    params: {},
    query: {},
    file: undefined,
    headers: {},
    ...overrides,
  };
}
function createRes(): any {
  const res: any = {};
  res.status = jest.fn<any>().mockReturnValue(res);
  res.json = jest.fn<any>().mockReturnValue(res);
  res.send = jest.fn<any>().mockReturnValue(res);
  res.setHeader = jest.fn<any>().mockReturnValue(res);
  res.end = jest.fn<any>().mockReturnValue(res);
  return res;
}

describe("shadowAi.ctrl", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("getInsightsSummary", () => {
    it("should return 200 with summary using default period", async () => {
      mockGetInsightsSummary.mockResolvedValue({ total_tools: 10 });
      const req = createReq();
      const res = createRes();
      await getInsightsSummary(req, res);
      expect(mockGetInsightsSummary).toHaveBeenCalledWith(1, 30);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 200 with summary using custom period", async () => {
      mockGetInsightsSummary.mockResolvedValue({ total_tools: 10 });
      const req = createReq({ query: { period: "60d" } });
      const res = createRes();
      await getInsightsSummary(req, res);
      expect(mockGetInsightsSummary).toHaveBeenCalledWith(1, 60);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetInsightsSummary.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getInsightsSummary(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getToolsByEvents", () => {
    it("should return 200 with data", async () => {
      mockGetToolsByEvents.mockResolvedValue([{ name: "Tool A" }]);
      const req = createReq();
      const res = createRes();
      await getToolsByEvents(req, res);
      expect(mockGetToolsByEvents).toHaveBeenCalledWith(1, 30, 6);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 200 with custom period and limit", async () => {
      mockGetToolsByEvents.mockResolvedValue([]);
      const req = createReq({ query: { period: "7d", limit: "10" } });
      const res = createRes();
      await getToolsByEvents(req, res);
      expect(mockGetToolsByEvents).toHaveBeenCalledWith(1, 7, 10);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetToolsByEvents.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getToolsByEvents(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getToolsByUsers", () => {
    it("should return 200 with data", async () => {
      mockGetToolsByUsers.mockResolvedValue([{ user: "test@test.com", count: 5 }]);
      const req = createReq();
      const res = createRes();
      await getToolsByUsers(req, res);
      expect(mockGetToolsByUsers).toHaveBeenCalledWith(1, 30, 6);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetToolsByUsers.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getToolsByUsers(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getUsersByDepartment", () => {
    it("should return 200 with data", async () => {
      mockGetUsersByDept.mockResolvedValue([{ department: "Engineering", count: 15 }]);
      const req = createReq();
      const res = createRes();
      await getUsersByDepartment(req, res);
      expect(mockGetUsersByDept).toHaveBeenCalledWith(1, 30);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetUsersByDept.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getUsersByDepartment(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getTrend", () => {
    it("should return 200 with default granularity", async () => {
      mockGetTrend.mockResolvedValue({ daily: [] });
      const req = createReq();
      const res = createRes();
      await getTrend(req, res);
      expect(mockGetTrend).toHaveBeenCalledWith(1, 30, "daily");
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 200 with daily granularity", async () => {
      mockGetTrend.mockResolvedValue({ daily: [] });
      const req = createReq({ query: { granularity: "daily" } });
      const res = createRes();
      await getTrend(req, res);
      expect(mockGetTrend).toHaveBeenCalledWith(1, 30, "daily");
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 200 with weekly granularity", async () => {
      mockGetTrend.mockResolvedValue({ weekly: [] });
      const req = createReq({ query: { granularity: "weekly" } });
      const res = createRes();
      await getTrend(req, res);
      expect(mockGetTrend).toHaveBeenCalledWith(1, 30, "weekly");
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 200 with monthly granularity", async () => {
      mockGetTrend.mockResolvedValue({ monthly: [] });
      const req = createReq({ query: { granularity: "monthly" } });
      const res = createRes();
      await getTrend(req, res);
      expect(mockGetTrend).toHaveBeenCalledWith(1, 30, "monthly");
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should fallback to daily for invalid granularity", async () => {
      mockGetTrend.mockResolvedValue({ daily: [] });
      const req = createReq({ query: { granularity: "yearly" } });
      const res = createRes();
      await getTrend(req, res);
      expect(mockGetTrend).toHaveBeenCalledWith(1, 30, "daily");
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetTrend.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getTrend(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getUsers", () => {
    it("should return 200 with default pagination", async () => {
      mockGetUserActivity.mockResolvedValue({ users: [], total: 0 });
      const req = createReq();
      const res = createRes();
      await getUsers(req, res);
      expect(mockGetUserActivity).toHaveBeenCalledWith(1, {
        page: 1,
        limit: 20,
        sort: undefined,
        department: undefined,
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 200 with query params", async () => {
      mockGetUserActivity.mockResolvedValue({ users: [{ email: "a@b.com" }], total: 1 });
      const req = createReq({
        query: { page: "2", limit: "10", sort: "email", department: "Engineering" },
      });
      const res = createRes();
      await getUsers(req, res);
      expect(mockGetUserActivity).toHaveBeenCalledWith(1, {
        page: 2,
        limit: 10,
        sort: "email",
        department: "Engineering",
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetUserActivity.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getUsers(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getUserDetail", () => {
    it("should return 200 with user detail", async () => {
      mockGetUserDetail.mockResolvedValue([{ tool_name: "ChatGPT", event_count: "10" }]);
      mockSequelizeQuery.mockResolvedValue([[{ department: "Engineering" }]]);
      const req = createReq({ params: { email: "test%40example.com" }, query: { period: "30d" } });
      const res = createRes();
      await getUserDetail(req, res);
      expect(mockGetUserDetail).toHaveBeenCalledWith(1, "test@example.com", 30);
      expect(mockSequelizeQuery).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should use Unknown department when query returns empty", async () => {
      mockGetUserDetail.mockResolvedValue([]);
      mockSequelizeQuery.mockResolvedValue([[]]);
      const req = createReq({ params: { email: "test%40example.com" } });
      const res = createRes();
      await getUserDetail(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetUserDetail.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { email: "test@test.com" } });
      const res = createRes();
      await getUserDetail(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getDepartmentActivity", () => {
    it("should return 200 with data", async () => {
      mockGetDeptActivity.mockResolvedValue([{ department: "Eng", event_count: 50 }]);
      const req = createReq();
      const res = createRes();
      await getDepartmentActivity(req, res);
      expect(mockGetDeptActivity).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetDeptActivity.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getDepartmentActivity(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getTools", () => {
    it("should return 200 with default pagination", async () => {
      mockGetAllTools.mockResolvedValue({ tools: [], total: 0 });
      const req = createReq();
      const res = createRes();
      await getTools(req, res);
      expect(mockGetAllTools).toHaveBeenCalledWith(1, {
        status: undefined,
        sort: undefined,
        page: 1,
        limit: 20,
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 200 with status filter", async () => {
      mockGetAllTools.mockResolvedValue({ tools: [{ id: 1, status: "detected" }], total: 1 });
      const req = createReq({ query: { status: "detected", sort: "name" } });
      const res = createRes();
      await getTools(req, res);
      expect(mockGetAllTools).toHaveBeenCalledWith(1, {
        status: "detected",
        sort: "name",
        page: 1,
        limit: 20,
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetAllTools.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getTools(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getToolById", () => {
    it("should return 400 for invalid id", async () => {
      const req = createReq({ params: { id: "abc" } });
      const res = createRes();
      await getToolById(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 404 when tool not found", async () => {
      mockGetToolById.mockResolvedValue(null);
      const req = createReq({ params: { id: "999" } });
      const res = createRes();
      await getToolById(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("should return 200 with tool details", async () => {
      mockGetToolById.mockResolvedValue({ id: 1, name: "ChatGPT" });
      mockGetToolDepts.mockResolvedValue([{ department: "Engineering" }]);
      mockGetToolTopUsers.mockResolvedValue([{ email: "a@b.com", count: 5 }]);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getToolById(req, res);
      expect(mockGetToolDepts).toHaveBeenCalledWith(1, 1);
      expect(mockGetToolTopUsers).toHaveBeenCalledWith(1, 1);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetToolById.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getToolById(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getToolById per-person usage", () => {
    it("names no user to a role that does not manage the organization", async () => {
      mockGetToolById.mockResolvedValue({ id: 1, name: "ChatGPT" });
      (getToolDepartmentsQuery as jest.MockedFunction<any>).mockResolvedValue([]);
      const req = createReq({ role: "Auditor", params: { id: "1" } });
      const res = createRes();
      await getToolById(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect((res.json as jest.Mock).mock.calls[0][0]).toMatchObject({
        data: { id: 1, top_users: [] },
      });
      expect(getToolTopUsersQuery).not.toHaveBeenCalled();
    });
  });

  describe("updateToolStatus", () => {
    it("should return 403 for non-write role", async () => {
      const req = createReq({ role: "Auditor", params: { id: "1" }, body: { status: "approved" } });
      const res = createRes();
      await updateToolStatus(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it("should return 400 for invalid id", async () => {
      const req = createReq({ params: { id: "abc" }, body: { status: "approved" } });
      const res = createRes();
      await updateToolStatus(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 400 for invalid status", async () => {
      const req = createReq({ params: { id: "1" }, body: { status: "invalid" } });
      const res = createRes();
      await updateToolStatus(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 404 when tool not found", async () => {
      mockUpdateToolStatus.mockResolvedValue(null);
      const req = createReq({ params: { id: "1" }, body: { status: "approved" } });
      const res = createRes();
      await updateToolStatus(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("should return 200 on success", async () => {
      mockUpdateToolStatus.mockResolvedValue({ id: 1, status: "approved" });
      const req = createReq({ params: { id: "1" }, body: { status: "approved" } });
      const res = createRes();
      await updateToolStatus(req, res);
      expect(mockUpdateToolStatus).toHaveBeenCalledWith(1, 1, "approved");
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockUpdateToolStatus.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" }, body: { status: "approved" } });
      const res = createRes();
      await updateToolStatus(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("startGovernance", () => {
    beforeEach(() => {
      (getUserByIdQuery as jest.MockedFunction<any>).mockResolvedValue({ id: 2 });
    });

    it("returns 400 when the governance owner is not in the organization", async () => {
      (getUserByIdQuery as jest.MockedFunction<any>).mockResolvedValue(null);
      mockGetToolById.mockResolvedValue({ id: 1, name: "ChatGPT" });
      const req = createReq({
        params: { id: "1" },
        body: {
          model_inventory: { provider: "OpenAI", model: "GPT-4" },
          governance_owner_id: "99",
        },
      });
      const res = createRes();
      await startGovernance(req, res);
      expect(getUserByIdQuery).toHaveBeenCalledWith(99, null, 1);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(mockSequelizeQuery).not.toHaveBeenCalled();
    });

    it("returns 409 and writes nothing when the tool is already governed", async () => {
      mockGetToolById.mockResolvedValue({ id: 1, name: "ChatGPT", model_inventory_id: 10 });
      const req = createReq({
        params: { id: "1" },
        body: {
          model_inventory: { provider: "OpenAI", model: "GPT-4" },
          governance_owner_id: "2",
          risk_assessment: { data_sensitivity: "High" },
        },
      });
      const res = createRes();
      await startGovernance(req, res);
      expect(res.status).toHaveBeenCalledWith(409);
      expect(mockSequelizeQuery).not.toHaveBeenCalled();
      expect(createModelRiskService).not.toHaveBeenCalled();
    });

    it("should return 403 for non-write role", async () => {
      const req = createReq({ role: "Auditor", params: { id: "1" }, body: {} });
      const res = createRes();
      await startGovernance(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it("should return 400 for invalid id", async () => {
      const req = createReq({ params: { id: "abc" }, body: {} });
      const res = createRes();
      await startGovernance(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 404 when tool not found", async () => {
      mockGetToolById.mockResolvedValue(null);
      const req = createReq({ params: { id: "1" }, body: {} });
      const res = createRes();
      await startGovernance(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("should return 400 when required fields missing", async () => {
      mockGetToolById.mockResolvedValue({ id: 1 });
      const req = createReq({
        params: { id: "1" },
        body: { model_inventory: { provider: "OpenAI" } },
      });
      const res = createRes();
      await startGovernance(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 400 when governance_owner_id is not a positive integer", async () => {
      mockGetToolById.mockResolvedValue({ id: 1 });
      const req = createReq({
        params: { id: "1" },
        body: {
          model_inventory: { provider: "OpenAI", model: "GPT-4" },
          governance_owner_id: "abc",
        },
      });
      const res = createRes();
      await startGovernance(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 201 on success", async () => {
      mockGetToolById.mockResolvedValue({ id: 1, name: "ChatGPT" });
      mockLinkTool.mockResolvedValue(undefined);
      mockSequelizeQuery.mockResolvedValueOnce(undefined); // UPDATE shadow_ai_tools
      const req = createReq({
        params: { id: "1" },
        body: {
          model_inventory: {
            provider: "OpenAI",
            model: "GPT-4",
            version: "1.0",
            status: "Pending",
          },
          governance_owner_id: "2",
        },
      });
      const res = createRes();
      await startGovernance(req, res);
      expect(mockLinkTool).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it("creates the model through the model service, in the transaction (M-M5)", async () => {
      mockGetToolById.mockResolvedValue({ id: 1, name: "ChatGPT" });
      mockLinkTool.mockResolvedValue(undefined);
      mockSequelizeQuery.mockResolvedValueOnce(undefined);
      const req = createReq({
        params: { id: "1" },
        body: {
          model_inventory: { provider: "OpenAI", model: "GPT-4", status: "Approved" },
          governance_owner_id: "2",
        },
      });
      await startGovernance(req, createRes());
      expect(createModelInventoryService).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: "OpenAI",
          model: "GPT-4",
          provider_model: "OpenAI / GPT-4",
          version: "N/A",
          status: "Approved",
          approver: null,
        }),
        expect.objectContaining({ organizationId: 1 }),
        expect.anything(),
      );
    });

    it("stores an unknown status as Pending", async () => {
      mockGetToolById.mockResolvedValue({ id: 1, name: "ChatGPT" });
      mockLinkTool.mockResolvedValue(undefined);
      mockSequelizeQuery.mockResolvedValueOnce(undefined);
      const req = createReq({
        params: { id: "1" },
        body: {
          model_inventory: { provider: "OpenAI", model: "GPT-4", status: "Deployed" },
          governance_owner_id: "2",
        },
      });
      await startGovernance(req, createRes());
      expect(createModelInventoryService).toHaveBeenCalledWith(
        expect.objectContaining({ status: "Pending" }),
        expect.anything(),
        expect.anything(),
      );
    });

    it("records the form's risk assessment as a risk on the new model", async () => {
      const mockCreateRisk = createModelRiskService as jest.MockedFunction<any>;
      mockCreateRisk.mockResolvedValue({ id: 55 });
      mockGetToolById.mockResolvedValue({ id: 1, name: "ChatGPT" });
      mockLinkTool.mockResolvedValue(undefined);
      mockSequelizeQuery.mockResolvedValueOnce(undefined); // UPDATE shadow_ai_tools
      const req = createReq({
        params: { id: "1" },
        body: {
          model_inventory: { provider: "OpenAI", model: "GPT-4" },
          governance_owner_id: "2",
          risk_assessment: { data_sensitivity: "High", description: "Customer data pasted in" },
        },
      });
      const res = createRes();
      await startGovernance(req, res);
      // The model risk service records the history and tells the owner.
      expect(mockCreateRisk).toHaveBeenCalledWith(
        expect.objectContaining({
          risk_name: "Use of ChatGPT",
          risk_level: "High",
          owner: "2",
          description: "Customer data pasted in",
          model_id: 10,
        }),
        { organizationId: 1, userId: expect.any(Number) },
        expect.anything(),
      );
      expect(mockLinkTool).toHaveBeenCalledWith(1, 1, 10, 55, expect.anything());
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ risk_entry_id: 55 }),
        }),
      );
    });

    it("creates no risk when the risk assessment is empty", async () => {
      const mockCreateRisk = createModelRiskService as jest.MockedFunction<any>;
      mockGetToolById.mockResolvedValue({ id: 1, name: "ChatGPT" });
      mockLinkTool.mockResolvedValue(undefined);
      mockSequelizeQuery.mockResolvedValueOnce(undefined);
      const req = createReq({
        params: { id: "1" },
        body: {
          model_inventory: { provider: "OpenAI", model: "GPT-4" },
          governance_owner_id: "2",
          risk_assessment: { description: "   " },
        },
      });
      const res = createRes();
      await startGovernance(req, res);
      expect(mockCreateRisk).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it.each([
      [true, true],
      [false, false],
    ])(
      "starts the lifecycle through the service when asked (service returns %p)",
      async (started, expected) => {
        const mockStart = startLifecycleForModel as jest.MockedFunction<any>;
        mockStart.mockResolvedValueOnce(started);
        mockGetToolById.mockResolvedValue({ id: 1, name: "ChatGPT" });
        mockLinkTool.mockResolvedValue(undefined);
        mockSequelizeQuery.mockResolvedValueOnce(undefined); // UPDATE shadow_ai_tools
        const req = createReq({
          params: { id: "1" },
          body: {
            model_inventory: { provider: "OpenAI", model: "GPT-4" },
            governance_owner_id: "2",
            start_lifecycle: true,
          },
        });
        const res = createRes();
        await startGovernance(req, res);
        expect(mockStart).toHaveBeenCalledWith(1, 10, expect.any(Number), expect.anything());
        // The enablement lookup runs before the transaction opens.
        const mockCanStart = canStartLifecycle as jest.MockedFunction<any>;
        const mockTransaction = sequelize.transaction as jest.MockedFunction<any>;
        expect(mockCanStart).toHaveBeenCalledWith(1);
        expect(mockCanStart.mock.invocationCallOrder[0]).toBeLessThan(
          mockTransaction.mock.invocationCallOrder[0],
        );
        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ lifecycle_initialized: expected }),
          }),
        );
      },
    );

    it("does not start the lifecycle when model-lifecycle is not enabled", async () => {
      const mockStart = startLifecycleForModel as jest.MockedFunction<any>;
      (canStartLifecycle as jest.MockedFunction<any>).mockResolvedValueOnce(false);
      mockGetToolById.mockResolvedValue({ id: 1, name: "ChatGPT" });
      mockLinkTool.mockResolvedValue(undefined);
      mockSequelizeQuery.mockResolvedValueOnce(undefined);
      const req = createReq({
        params: { id: "1" },
        body: {
          model_inventory: { provider: "OpenAI", model: "GPT-4" },
          governance_owner_id: "2",
          start_lifecycle: true,
        },
      });
      const res = createRes();
      await startGovernance(req, res);
      expect(mockStart).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ lifecycle_initialized: false }),
        }),
      );
    });

    it("does not touch the lifecycle when it was not asked for", async () => {
      const mockStart = startLifecycleForModel as jest.MockedFunction<any>;
      mockGetToolById.mockResolvedValue({ id: 1, name: "ChatGPT" });
      mockLinkTool.mockResolvedValue(undefined);
      mockSequelizeQuery.mockResolvedValueOnce(undefined);
      const req = createReq({
        params: { id: "1" },
        body: {
          model_inventory: { provider: "OpenAI", model: "GPT-4" },
          governance_owner_id: "2",
        },
      });
      const res = createRes();
      await startGovernance(req, res);
      expect(canStartLifecycle).not.toHaveBeenCalled();
      expect(mockStart).not.toHaveBeenCalled();
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ lifecycle_initialized: false }),
        }),
      );
    });

    it("should return 500 on error", async () => {
      mockGetToolById.mockRejectedValue(new Error("DB error"));
      const req = createReq({
        params: { id: "1" },
        body: {
          model_inventory: { provider: "OpenAI", model: "GPT-4" },
          governance_owner_id: "2",
        },
      });
      const res = createRes();
      await startGovernance(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getRules", () => {
    it("should return 200 with rules", async () => {
      mockGetAllRules.mockResolvedValue([{ id: 1, name: "Rule 1" }]);
      const req = createReq();
      const res = createRes();
      await getRules(req, res);
      expect(mockGetAllRules).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetAllRules.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getRules(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("createRule", () => {
    it("should return 403 for non-write role", async () => {
      const req = createReq({ role: "Auditor", body: { name: "Rule 1" } });
      const res = createRes();
      await createRule(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it("should return 400 when required fields missing", async () => {
      const req = createReq({ body: { name: "Rule 1" } });
      const res = createRes();
      await createRule(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it.each([
      ["an object of flags", { notify: true }],
      ["a list of strings", ["notify"]],
      ["an action without a type", [{}]],
    ])("should return 400 without saving when actions is %s", async (_label, actions) => {
      const req = createReq({ body: { name: "Rule 1", trigger_type: "threshold", actions } });
      const res = createRes();
      await createRule(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(mockCreateRule).not.toHaveBeenCalled();
    });

    it("should return 201 on success", async () => {
      mockCreateRule.mockResolvedValue({ id: 1, name: "Rule 1" });
      const req = createReq({
        body: {
          name: "Rule 1",
          description: "desc",
          trigger_type: "threshold",
          actions: [{ type: "send_alert" }],
          trigger_config: { threshold: 100 },
          cooldown_minutes: 60,
          is_active: true,
          notification_user_ids: [1, 2],
        },
      });
      const res = createRes();
      await createRule(req, res);
      expect(mockCreateRule).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it("should return 500 on error", async () => {
      mockCreateRule.mockRejectedValue(new Error("DB error"));
      const req = createReq({
        body: { name: "Rule 1", trigger_type: "threshold", actions: [{ type: "send_alert" }] },
      });
      const res = createRes();
      await createRule(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("updateRule", () => {
    it("should return 403 for non-write role", async () => {
      const req = createReq({ role: "Auditor", params: { id: "1" } });
      const res = createRes();
      await updateRule(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it("should return 400 for invalid id", async () => {
      const req = createReq({ params: { id: "abc" } });
      const res = createRes();
      await updateRule(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 404 when rule not found", async () => {
      mockUpdateRule.mockResolvedValue(null);
      const req = createReq({ params: { id: "999" } });
      const res = createRes();
      await updateRule(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("should return 400 without saving when actions is not a list of typed actions", async () => {
      const req = createReq({ params: { id: "1" }, body: { actions: { notify: true } } });
      const res = createRes();
      await updateRule(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(mockUpdateRule).not.toHaveBeenCalled();
    });

    it("should return 200 on success", async () => {
      mockUpdateRule.mockResolvedValue({ id: 1, name: "Updated" });
      const req = createReq({ params: { id: "1" }, body: { name: "Updated" } });
      const res = createRes();
      await updateRule(req, res);
      expect(mockUpdateRule).toHaveBeenCalledWith(1, 1, { name: "Updated" });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockUpdateRule.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await updateRule(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("deleteRule", () => {
    it("should return 403 for non-write role", async () => {
      const req = createReq({ role: "Auditor", params: { id: "1" } });
      const res = createRes();
      await deleteRule(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it("should return 400 for invalid id", async () => {
      const req = createReq({ params: { id: "abc" } });
      const res = createRes();
      await deleteRule(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 404 when rule not found", async () => {
      mockDeleteRule.mockResolvedValue(null);
      const req = createReq({ params: { id: "999" } });
      const res = createRes();
      await deleteRule(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("should return 200 on success", async () => {
      mockDeleteRule.mockResolvedValue(true);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await deleteRule(req, res);
      expect(mockDeleteRule).toHaveBeenCalledWith(1, 1);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockDeleteRule.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await deleteRule(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getAlertHistory", () => {
    it("should return 200 with default pagination", async () => {
      mockGetAlertHistory.mockResolvedValue({ alerts: [], total: 0 });
      const req = createReq();
      const res = createRes();
      await getAlertHistory(req, res);
      expect(mockGetAlertHistory).toHaveBeenCalledWith(1, {
        page: 1,
        limit: 20,
        ruleId: undefined,
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 200 with ruleId filter", async () => {
      mockGetAlertHistory.mockResolvedValue({ alerts: [{ id: 1 }], total: 1 });
      const req = createReq({ query: { ruleId: "5", page: "2", limit: "10" } });
      const res = createRes();
      await getAlertHistory(req, res);
      expect(mockGetAlertHistory).toHaveBeenCalledWith(1, { page: 2, limit: 10, ruleId: 5 });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetAlertHistory.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getAlertHistory(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getAlertHistory per-person usage", () => {
    const history = () => ({
      total: 2,
      alerts: [
        { id: 1, trigger_data: { user_email: "a@x.test", tool_name: "ChatGPT" } },
        { id: 2, trigger_data: { first_user: "b@x.test", tool_name: "Cursor" } },
      ],
    });

    it("drops the users' addresses for a role that does not manage the organization", async () => {
      mockGetAlertHistory.mockResolvedValue(history());
      const res = createRes();
      await getAlertHistory(createReq({ role: "Editor" }), res);
      expect((res.json as jest.Mock).mock.calls[0][0]).toMatchObject({
        data: {
          total: 2,
          alerts: [
            { id: 1, trigger_data: { tool_name: "ChatGPT" } },
            { id: 2, trigger_data: { tool_name: "Cursor" } },
          ],
        },
      });
      expect(JSON.stringify((res.json as jest.Mock).mock.calls[0][0])).not.toContain("@x.test");
    });

    it("keeps them for an Admin", async () => {
      mockGetAlertHistory.mockResolvedValue(history());
      const res = createRes();
      await getAlertHistory(createReq({ role: "Admin" }), res);
      expect((res.json as jest.Mock).mock.calls[0][0]).toMatchObject({ data: history() });
    });
  });

  describe("getSyslogStatus", () => {
    const mockState = getSyslogListenerState as jest.MockedFunction<any>;
    const mockConfig = readSyslogListenerConfig as jest.MockedFunction<any>;
    beforeEach(() => {
      mockConfig.mockReturnValue({
        enabled: true,
        port: 6514,
        tlsCertFile: "/c.pem",
        tlsKeyFile: "/k.pem",
        allowPlaintext: false,
        allowIpOnly: false,
        multiTenancy: false,
      });
    });

    it("reports a running listener", async () => {
      mockState.mockReturnValue({ started: true, lastStartError: null });
      const res = createRes();
      await getSyslogStatus(createReq(), res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0][0].data).toEqual({
        enabled: true,
        port: 6514,
        tls: true,
        plaintext: false,
        ipOnly: false,
        running: true,
        startError: null,
      });
    });

    it("reports an enabled listener that failed to start, with the reason", async () => {
      const startError = {
        code: "EADDRINUSE",
        message: "listen EADDRINUSE: address already in use",
      };
      mockState.mockReturnValue({ started: false, lastStartError: startError });
      const res = createRes();
      await getSyslogStatus(createReq(), res);
      expect(res.json.mock.calls[0][0].data).toEqual(
        expect.objectContaining({ enabled: true, running: false, startError }),
      );
    });

    it("returns 403 for non-admin", async () => {
      const res = createRes();
      await getSyslogStatus(createReq({ role: "Editor" }), res);
      expect(res.status).toHaveBeenCalledWith(403);
    });
  });

  describe("getSyslogConfigs", () => {
    it("should return 403 for non-admin", async () => {
      const req = createReq({ role: "Editor" });
      const res = createRes();
      await getSyslogConfigs(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it("should return 200 for admin", async () => {
      mockGetSyslogConfigs.mockResolvedValue([{ id: 1, source_identifier: "fw-01" }]);
      const req = createReq();
      const res = createRes();
      await getSyslogConfigs(req, res);
      expect(mockGetSyslogConfigs).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 200 for super admin", async () => {
      mockGetSyslogConfigs.mockResolvedValue([]);
      const req = createReq({ role: "SuperAdmin" });
      const res = createRes();
      await getSyslogConfigs(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetSyslogConfigs.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getSyslogConfigs(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("createSyslogConfig", () => {
    it("should return 403 for non-admin", async () => {
      const req = createReq({
        role: "Editor",
        body: { source_identifier: "fw-01", parser_type: "zscaler" },
      });
      const res = createRes();
      await createSyslogConfig(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it("should return 400 when parser_type is missing", async () => {
      const req = createReq({ body: { source_identifier: "10.0.0.5" } });
      const res = createRes();
      await createSyslogConfig(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 400 for invalid parser_type", async () => {
      const req = createReq({ body: { source_identifier: "fw-01", parser_type: "invalid" } });
      const res = createRes();
      await createSyslogConfig(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 201 on success", async () => {
      mockCreateSyslogConfig.mockResolvedValue({
        config: { id: 1, source_identifier: "10.0.0.5", parser_type: "zscaler" },
        key: "vwsl_1_key",
      });
      const req = createReq({
        body: { source_identifier: "10.0.0.5", parser_type: "zscaler", is_active: true },
      });
      const res = createRes();
      await createSyslogConfig(req, res);
      expect(mockCreateSyslogConfig).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ id: 1, key: "vwsl_1_key" }),
        }),
      );
    });

    it("should store the sender IP normalised", async () => {
      mockCreateSyslogConfig.mockResolvedValue({ config: { id: 1 }, key: "k" });
      const req = createReq({
        body: { source_identifier: "::ffff:10.0.0.9", parser_type: "squid" },
      });
      await createSyslogConfig(req, createRes());
      expect(mockCreateSyslogConfig).toHaveBeenCalledWith(1, {
        source_identifier: "10.0.0.9",
        parser_type: "squid",
        is_active: true,
      });
    });

    it("should create a source without a sender IP", async () => {
      mockCreateSyslogConfig.mockResolvedValue({ config: { id: 1 }, key: "k" });
      const req = createReq({ body: { parser_type: "squid" } });
      const res = createRes();
      await createSyslogConfig(req, res);
      expect(mockCreateSyslogConfig).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ source_identifier: null }),
      );
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it("should return 500 on error", async () => {
      mockCreateSyslogConfig.mockRejectedValue(new Error("DB error"));
      const req = createReq({ body: { source_identifier: "fw-01", parser_type: "zscaler" } });
      const res = createRes();
      await createSyslogConfig(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("updateSyslogConfig", () => {
    it("should return 403 for non-admin", async () => {
      const req = createReq({ role: "Editor", params: { id: "1" } });
      const res = createRes();
      await updateSyslogConfig(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it("should return 400 for invalid id", async () => {
      const req = createReq({ params: { id: "abc" } });
      const res = createRes();
      await updateSyslogConfig(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 400 for invalid parser_type", async () => {
      const req = createReq({
        params: { id: "1" },
        body: { parser_type: "invalid" },
      });
      const res = createRes();
      await updateSyslogConfig(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 404 when config not found", async () => {
      mockUpdateSyslogConfig.mockResolvedValue(null);
      const req = createReq({ params: { id: "1" }, body: { source_identifier: "10.0.0.5" } });
      const res = createRes();
      await updateSyslogConfig(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("should return 200 on success", async () => {
      mockUpdateSyslogConfig.mockResolvedValue({ id: 1, source_identifier: "10.0.0.7" });
      const req = createReq({
        params: { id: "1" },
        body: { source_identifier: " ::ffff:10.0.0.7 " },
      });
      const res = createRes();
      await updateSyslogConfig(req, res);
      expect(mockUpdateSyslogConfig).toHaveBeenCalledWith(1, 1, {
        source_identifier: "10.0.0.7",
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should clear the sender IP with an empty string", async () => {
      mockUpdateSyslogConfig.mockResolvedValue({ id: 1, source_identifier: null });
      const req = createReq({ params: { id: "1" }, body: { source_identifier: "" } });
      await updateSyslogConfig(req, createRes());
      expect(mockUpdateSyslogConfig).toHaveBeenCalledWith(1, 1, { source_identifier: null });
    });

    it("should return 500 on error", async () => {
      mockUpdateSyslogConfig.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" }, body: {} });
      const res = createRes();
      await updateSyslogConfig(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("source cache invalidation after a syslog config write", () => {
    const config = { id: 1, parser_type: "zscaler", source_identifier: null, is_active: true };
    const rlsTransaction = { afterCommit: jest.fn() };
    const writes: [string, (req: any, res: any) => Promise<unknown>, () => void, any][] = [
      [
        "create",
        createSyslogConfig,
        () => mockCreateSyslogConfig.mockResolvedValue({ config, key: "vwsl_k" }),
        { body: { parser_type: "zscaler" } },
      ],
      [
        "update",
        updateSyslogConfig,
        () => mockUpdateSyslogConfig.mockResolvedValue(config),
        { params: { id: "1" }, body: { is_active: false } },
      ],
      [
        "delete",
        deleteSyslogConfig,
        () => mockDeleteSyslogConfig.mockResolvedValue(true),
        { params: { id: "1" } },
      ],
      [
        "regenerate",
        regenerateSyslogKey,
        () =>
          (regenerateSyslogKeyQuery as jest.MockedFunction<any>).mockResolvedValue({
            config,
            key: "vwsl_k",
          }),
        { params: { id: "1" } },
      ],
    ];

    it.each(writes)(
      "%s waits for the request's RLS transaction to commit",
      async (_name, handler, arrange, overrides) => {
        arrange();
        const res = createRes();
        await handler(createReq({ ...overrides, rlsTransaction }), res);
        expect(res.status.mock.calls[0][0]).toBeLessThan(400);
        expect(invalidateSourceCacheAfterCommit).toHaveBeenCalledTimes(1);
        expect(invalidateSourceCacheAfterCommit).toHaveBeenCalledWith(rlsTransaction);
      },
    );

    it.each(writes)(
      "%s invalidates at once without RLS enforcement",
      async (_name, handler, arrange, overrides) => {
        arrange();
        await handler(createReq(overrides), createRes());
        expect(invalidateSourceCacheAfterCommit).toHaveBeenCalledWith(undefined);
      },
    );
  });

  describe("deleteSyslogConfig", () => {
    it("should return 403 for non-admin", async () => {
      const req = createReq({ role: "Editor", params: { id: "1" } });
      const res = createRes();
      await deleteSyslogConfig(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it("should return 400 for invalid id", async () => {
      const req = createReq({ params: { id: "abc" } });
      const res = createRes();
      await deleteSyslogConfig(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 404 when config not found", async () => {
      mockDeleteSyslogConfig.mockResolvedValue(null);
      const req = createReq({ params: { id: "999" } });
      const res = createRes();
      await deleteSyslogConfig(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("should return 200 on success", async () => {
      mockDeleteSyslogConfig.mockResolvedValue(true);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await deleteSyslogConfig(req, res);
      expect(mockDeleteSyslogConfig).toHaveBeenCalledWith(1, 1);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockDeleteSyslogConfig.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await deleteSyslogConfig(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getSettings", () => {
    it("should return 200 with settings", async () => {
      mockGetSettings.mockResolvedValue({ rate_limit_max_events_per_hour: 1000 });
      const req = createReq();
      const res = createRes();
      await getSettings(req, res);
      expect(mockGetSettings).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockGetSettings.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getSettings(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("updateSettings", () => {
    it("should return 403 for non-admin", async () => {
      const req = createReq({ role: "Editor" });
      const res = createRes();
      await updateSettings(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it("lets a custom role granted organization.admin save retention periods", async () => {
      mockUpdateSettings.mockResolvedValue({ retention_events_days: 60 });
      const res = createRes();
      await updateSettings(
        createReq({ role: "Compliance lead", body: { retention_events_days: 60 } }),
        res,
      );
      expect(mockUpdateSettings).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("keeps the rate limit admin-only, even for a role granted organization.admin", async () => {
      const res = createRes();
      await updateSettings(
        createReq({
          role: "Compliance lead",
          body: { retention_events_days: 60, rate_limit_max_events_per_hour: 5 },
        }),
        res,
      );
      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockUpdateSettings).not.toHaveBeenCalled();
    });

    it("refuses an elected SuperAdmin whose org role is Editor", async () => {
      // SuperAdmin is a cross-tenant grant; inside an org the org role decides.
      const res = createRes();
      await updateSettings(
        createReq({ role: "Editor", isSuperAdmin: true, body: { retention_events_days: 60 } }),
        res,
      );
      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockUpdateSettings).not.toHaveBeenCalled();
    });

    it("keeps the rate limit to the Admin and SuperAdmin roles", async () => {
      const res = createRes();
      await updateSettings(
        createReq({
          role: "Editor",
          isSuperAdmin: true,
          body: { rate_limit_max_events_per_hour: 5 },
        }),
        res,
      );
      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockUpdateSettings).not.toHaveBeenCalled();
    });

    it("rejects a retention change from a role without organization.admin", async () => {
      const res = createRes();
      await updateSettings(createReq({ role: "Editor", body: { retention_events_days: 60 } }), res);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(mockUpdateSettings).not.toHaveBeenCalled();
    });

    it("should return 200 on success", async () => {
      mockUpdateSettings.mockResolvedValue({ rate_limit_max_events_per_hour: 2000 });
      const req = createReq({
        body: {
          rate_limit_max_events_per_hour: 2000,
          retention_events_days: 90,
          retention_daily_rollups_days: 365,
          retention_alert_history_days: 30,
        },
      });
      const res = createRes();
      await updateSettings(req, res);
      expect(mockUpdateSettings).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      mockUpdateSettings.mockRejectedValue(new Error("DB error"));
      const req = createReq({ body: {} });
      const res = createRes();
      await updateSettings(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });

    const retention = {
      retention_events_days: 30,
      retention_daily_rollups_days: 365,
      retention_alert_history_days: 0,
    };

    it("records a changed retention period in the audit ledger", async () => {
      mockLockSettings.mockResolvedValue({ ...retention, rate_limit_max_events_per_hour: 100 });
      mockUpdateSettings.mockResolvedValue({ ...retention, retention_events_days: 90 });
      const res = createRes();
      await updateSettings(createReq({ body: { retention_events_days: 90 } }), res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(appendRetentionChangeToLedger).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 1,
          userId: 1,
          description: "Shadow AI retention changed: event retention from 30 days to 90 days",
        }),
      );
    });

    it("records nothing when only the rate limit changes", async () => {
      mockUpdateSettings.mockResolvedValue({ ...retention, rate_limit_max_events_per_hour: 5 });
      await updateSettings(createReq({ body: { rate_limit_max_events_per_hour: 5 } }), createRes());
      expect(mockLockSettings).not.toHaveBeenCalled();
      expect(appendRetentionChangeToLedger).not.toHaveBeenCalled();
    });

    it("records nothing when a retention value is sent unchanged", async () => {
      mockLockSettings.mockResolvedValue(retention);
      mockUpdateSettings.mockResolvedValue(retention);
      await updateSettings(createReq({ body: { retention_events_days: 30 } }), createRes());
      expect(appendRetentionChangeToLedger).not.toHaveBeenCalled();
    });

    it("reads the old periods under a lock in the save's transaction", async () => {
      const tx = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as jest.MockedFunction<any>).mockResolvedValueOnce(tx);
      mockLockSettings.mockResolvedValue(retention);
      mockUpdateSettings.mockResolvedValue({ ...retention, retention_events_days: 60 });
      await updateSettings(createReq({ body: { retention_events_days: 60 } }), createRes());
      expect(mockLockSettings).toHaveBeenCalledWith(1, tx);
      expect(mockUpdateSettings).toHaveBeenCalledWith(1, expect.anything(), tx);
      expect(tx.commit).toHaveBeenCalled();
      expect(mockLockSettings.mock.invocationCallOrder[0]).toBeLessThan(
        mockUpdateSettings.mock.invocationCallOrder[0],
      );
    });

    it("rolls back and saves nothing when the locked read fails", async () => {
      const tx = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as jest.MockedFunction<any>).mockResolvedValueOnce(tx);
      mockLockSettings.mockRejectedValue(new Error("read failed"));
      const res = createRes();
      await updateSettings(createReq({ body: { retention_alert_history_days: 0 } }), res);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(tx.rollback).toHaveBeenCalled();
      expect(mockUpdateSettings).not.toHaveBeenCalled();
      expect(appendRetentionChangeToLedger).not.toHaveBeenCalled();
    });
  });

  describe("describeShadowAiRetentionChanges", () => {
    it("describes only requested keys that changed, 0 as indefinitely", () => {
      expect(
        describeShadowAiRetentionChanges(
          { retention_events_days: 30, retention_daily_rollups_days: 365 },
          { retention_events_days: 0, retention_daily_rollups_days: 180 },
          { retention_events_days: 0 },
        ),
      ).toEqual(["event retention from 30 days to indefinitely"]);
    });
  });
});
