import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import request from "supertest";
import express from "express";

// Per-person AI usage (e-mail addresses) is for whoever manages the
// organization; the counts on Insights stay open to every member.

// x-role stands in for the token's role.
jest.mock("../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: (req: any, _res: any, next: any) => {
    req.userId = 9;
    req.organizationId = 42;
    req.role = req.headers["x-role"];
    req.t = (key: string) => key;
    next();
  },
}));
jest.mock("../../utils/roleMap", () => ({
  getRoleByName: jest.fn(async (_orgId: number | null, name: string) =>
    ["Admin", "Editor", "Reviewer", "Auditor"].includes(name)
      ? { id: 1, name, organizationId: null }
      : undefined,
  ),
}));
jest.mock("../../controllers/shadowAiApiKey.ctrl", () => ({
  createApiKey: jest.fn(),
  listApiKeys: jest.fn(),
  revokeApiKey: jest.fn(),
  deleteApiKey: jest.fn(),
}));
jest.mock("../../controllers/shadowAi.ctrl", () => {
  const ok = (_req: any, res: any) => res.status(200).json({ ok: true });
  return Object.fromEntries(
    [
      "getInsightsSummary",
      "getToolsByEvents",
      "getToolsByUsers",
      "getUsersByDepartment",
      "getTrend",
      "getUsers",
      "getUserDetail",
      "getDepartmentActivity",
      "getTools",
      "getToolById",
      "updateToolStatus",
      "startGovernance",
      "getRules",
      "createRule",
      "updateRule",
      "deleteRule",
      "getAlertHistory",
      "getSyslogConfigs",
      "createSyslogConfig",
      "updateSyslogConfig",
      "deleteSyslogConfig",
      "getSettings",
      "updateSettings",
    ].map((name) => [name, jest.fn(ok)]),
  );
});

import routes from "../shadowAi.route";
import * as controllers from "../../controllers/shadowAi.ctrl";

const app = express();
app.use("/api/shadow-ai", routes);

const get = (path: string, role: string) =>
  request(app).get(`/api/shadow-ai${path}`).set("x-role", role);

const perPerson: [string, jest.Mock][] = [
  ["/users", controllers.getUsers as jest.Mock],
  ["/users/a%40x.test/activity", controllers.getUserDetail as jest.Mock],
  ["/departments", controllers.getDepartmentActivity as jest.Mock],
];

describe("/api/shadow-ai per-person usage needs organization.admin", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each(["Auditor", "Editor", "Reviewer"])("refuses a %s", async (role) => {
    for (const [path, ctrl] of perPerson) {
      expect((await get(path, role)).status).toBe(403);
      expect(ctrl).not.toHaveBeenCalled();
    }
  });

  it.each(perPerson)("%s lets an Admin through", async (path, ctrl) => {
    expect((await get(path, "Admin")).status).toBe(200);
    expect(ctrl).toHaveBeenCalled();
  });

  it("keeps the Insights counts open to every member", async () => {
    for (const path of ["/insights/summary", "/insights/users-by-department"]) {
      expect((await get(path, "Auditor")).status).toBe(200);
    }
  });
});
