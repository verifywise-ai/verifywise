import request from "supertest";
import express from "express";

// The session decides who and which organization: x-org / x-role / x-super
// stand in for its claims; no Authorization header is a 401.
jest.mock("../../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: (req: any, res: any, next: any) => {
    if (!req.headers.authorization) return res.status(401).json({ message: "Unauthorized" });
    req.userId = 7;
    req.organizationId =
      req.headers["x-org"] === "none" ? undefined : Number(req.headers["x-org"] ?? 3);
    req.role = req.headers["x-role"] ?? "Admin";
    req.isSuperAdmin = req.headers["x-super"] === "true";
    req.t = (key: string) => key;
    next();
  },
}));
jest.mock("../../../utils/mcpCallLog.utils", () => ({
  MCP_CALL_OUTCOMES: ["success", "tool_error", "protocol_error", "denied", "failed"],
  listMcpCallLogsQuery: jest.fn(),
  listMcpCallToolNamesQuery: jest.fn(),
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  logStructured: jest.fn(),
}));

import routes from "../mcp-calls.route";
import { listMcpCallLogsQuery, listMcpCallToolNamesQuery } from "../../../utils/mcpCallLog.utils";

const list = listMcpCallLogsQuery as jest.Mock;
const toolNames = listMcpCallToolNamesQuery as jest.Mock;

const app = express();
app.use("/api/v1/mcp-calls", routes);

const row = {
  id: "41",
  created_at: "2026-12-08T09:00:00.000Z",
  user_id: 7,
  user_email: "admin@acme.io",
  auth_method: "oauth",
  client_name: "Claude",
  api_token_name: null,
  method: "tools/call",
  tool_name: "list_risks",
  arguments: { status: "open" },
  outcome: "success",
  error_message: null,
  http_status: 200,
  duration_ms: 42,
  ip_address: "203.0.113.9",
  user_agent: "Claude-User",
};

const get = (query = "", headers: Record<string, string> = {}) =>
  request(app).get(`/api/v1/mcp-calls${query}`).set("Authorization", "Bearer t").set(headers);

beforeEach(() => {
  jest.clearAllMocks();
  list.mockResolvedValue({ rows: [row], total: 1 });
  toolNames.mockResolvedValue(["list_risks"]);
});

describe("GET /api/v1/mcp-calls", () => {
  it("answers 401 without a session", async () => {
    expect((await request(app).get("/api/v1/mcp-calls")).status).toBe(401);
    expect(list).not.toHaveBeenCalled();
  });

  it("lists an Admin's organization's calls, newest page first", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      entries: [
        {
          id: 41,
          createdAt: row.created_at,
          user: { id: 7, email: "admin@acme.io" },
          authMethod: "oauth",
          clientName: "Claude",
          apiTokenName: null,
          method: "tools/call",
          toolName: "list_risks",
          arguments: { status: "open" },
          outcome: "success",
          errorMessage: null,
          httpStatus: 200,
          durationMs: 42,
          ipAddress: "203.0.113.9",
          userAgent: "Claude-User",
        },
      ],
      total: 1,
      page: 1,
      pageSize: 25,
      tools: ["list_risks"],
    });
    expect(list).toHaveBeenCalledWith({
      organizationId: 3,
      outcome: undefined,
      toolName: undefined,
      userId: undefined,
      limit: 25,
      offset: 0,
    });
    expect(toolNames).toHaveBeenCalledWith(3);
  });

  /** Tenancy comes from the session, never from the request. */
  it("reads only the session's organization, whatever the query names", async () => {
    await get("?organizationId=99&organization_id=99", { "x-org": "5" });
    expect(list.mock.calls[0][0].organizationId).toBe(5);
    expect(toolNames).toHaveBeenCalledWith(5);
  });

  it.each(["Editor", "Reviewer", "Auditor"])("refuses a %s", async (role) => {
    const res = await get("", { "x-role": role });
    expect(res.status).toBe(403);
    expect(list).not.toHaveBeenCalled();
  });

  /** A super admin who is not an Admin of the session's organization does not read its calls. */
  it("refuses the organization scope to a super admin who is not its Admin", async () => {
    const res = await get("", { "x-role": "Editor", "x-super": "true" });
    expect(res.status).toBe(403);
  });

  it("gives super admins the deployment-wide calls, and nobody else", async () => {
    const res = await get("?scope=deployment", { "x-super": "true", "x-org": "none" });
    expect(res.status).toBe(200);
    expect(list.mock.calls[0][0].organizationId).toBeNull();
    expect(toolNames).toHaveBeenCalledWith(null);

    jest.clearAllMocks();
    const admin = await get("?scope=deployment");
    expect(admin.status).toBe(403);
    expect(list).not.toHaveBeenCalled();
  });

  it("passes the filters and the page on", async () => {
    await get("?outcome=tool_error&tool=delete_risk&userId=8&page=3&pageSize=10");
    expect(list).toHaveBeenCalledWith({
      organizationId: 3,
      outcome: "tool_error",
      toolName: "delete_risk",
      userId: 8,
      limit: 10,
      offset: 20,
    });
  });

  it.each([
    ["?scope=everything", "Invalid scope"],
    ["?page=0", "Invalid page"],
    ["?page=10001", "Invalid page"],
    ["?pageSize=101", "Page size must be between 1 and {max}"],
    ["?userId=abc", "Invalid user id"],
    ["?outcome=great", "Invalid outcome"],
    ["?tool=DROP%20TABLE", "Invalid tool name"],
  ])("rejects %s", async (query, message) => {
    const res = await get(query);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(message);
    expect(list).not.toHaveBeenCalled();
  });

  it("answers 500 when the log cannot be read", async () => {
    list.mockRejectedValue(new Error("db down"));
    expect((await get()).status).toBe(500);
  });
});
