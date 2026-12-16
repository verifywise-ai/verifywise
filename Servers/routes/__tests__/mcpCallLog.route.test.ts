import request from "supertest";
import express from "express";

/**
 * The call log end to end: the real /api/mcp router, MCP server and SDK
 * transport, with the auth middleware, the tools and the insert stubbed.
 * x-role / x-super / x-grant stand in for the token's claims.
 */
jest.mock("../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: jest.fn(),
  authenticateJWTForMcp: (req: any, res: any, next: any) => {
    if (req.headers.authorization !== "Bearer ok") {
      return res.status(401).json({ message: "Unauthorized" });
    }
    req.userId = 7;
    req.role = req.headers["x-role"] ?? "Admin";
    req.organizationId = 3;
    req.isSuperAdmin = req.headers["x-super"] === "true";
    if (req.headers["x-grant"]) req.mcpGrantId = Number(req.headers["x-grant"]);
    next();
  },
}));
jest.mock("../../database/db", () => ({ sequelize: {} }));
jest.mock("../../utils/superAdmin.utils", () => ({
  organizationExists: jest.fn(async () => true),
}));
jest.mock("../../utils/mcpCallLog.utils", () => ({ insertMcpCallLogsQuery: jest.fn() }));
jest.mock("../../mcp/tools/organizations", () => ({
  organizationTools: [tool("list_organizations")],
}));
jest.mock("../../mcp/tools/users", () => ({ userTools: [], organizationUserTools: [] }));
jest.mock("../../mcp/tools/useCases", () => ({ useCaseTools: [tool("list_use_cases")] }));
jest.mock("../../mcp/tools/risks", () => ({
  riskTools: [
    {
      ...tool("delete_risk"),
      handler: async () => {
        throw new Error("No risk with id 9.");
      },
    },
  ],
}));
jest.mock("../../mcp/tools/compliance", () => ({ complianceTools: [] }));
jest.mock("../../mcp/tools/vendors", () => ({ vendorTools: [] }));
jest.mock("../../mcp/tools/policies", () => ({ policyTools: [] }));
jest.mock("../../mcp/tools/models", () => ({ modelTools: [] }));
jest.mock("../../mcp/tools/incidents", () => ({ incidentTools: [] }));
jest.mock("../../mcp/tools/tasks", () => ({ taskTools: [] }));
jest.mock("../../mcp/tools/trainings", () => ({ trainingTools: [] }));
jest.mock("../../mcp/tools/datasets", () => ({ datasetTools: [] }));

function tool(name: string) {
  const { z } = jest.requireActual("zod");
  return {
    name,
    title: name,
    description: name,
    inputSchema: { query: z.string().optional(), password: z.string().optional() },
    handler: async () => ({ content: [{ type: "text", text: "[]" }] }),
  };
}

import mcpRoutes from "../mcp.route";
import { insertMcpCallLogsQuery } from "../../utils/mcpCallLog.utils";

const insert = insertMcpCallLogsQuery as jest.Mock;

const app = express();
app.use(express.json());
app.use((req: any, _res, next) => {
  req.t = (key: string) => key;
  next();
});
app.use("/api/mcp", mcpRoutes);

function call(body: unknown, headers: Record<string, string> = {}) {
  return request(app)
    .post("/api/mcp")
    .set("Authorization", "Bearer ok")
    .set("Accept", "application/json, text/event-stream")
    .set("User-Agent", "claude-code/2.1")
    .set(headers)
    .send(body as object);
}

/** The rows written for the last request (written once its response finished). */
async function loggedRows() {
  await new Promise((resolve) => setImmediate(resolve));
  expect(insert).toHaveBeenCalledTimes(1);
  return insert.mock.calls[0][0];
}

beforeEach(() => {
  jest.clearAllMocks();
  insert.mockResolvedValue(undefined);
  delete process.env.FRONTEND_URL;
});

describe("MCP call log", () => {
  it("logs a tool call that succeeded, with redacted arguments and the connection", async () => {
    const res = await call(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_use_cases", arguments: { query: "credit", password: "x" } },
      },
      { "x-grant": "11" },
    );
    expect(res.status).toBe(200);
    expect(await loggedRows()).toEqual([
      expect.objectContaining({
        organizationId: 3,
        userId: 7,
        authMethod: "oauth",
        oauthGrantId: 11,
        method: "tools/call",
        toolName: "list_use_cases",
        arguments: { query: "credit", password: "[redacted]" },
        outcome: "success",
        httpStatus: 200,
        userAgent: "claude-code/2.1",
      }),
    ]);
  });

  it("logs a tool that failed, with the message the model got", async () => {
    await call({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "delete_risk", arguments: {} },
    });
    expect((await loggedRows())[0]).toMatchObject({
      toolName: "delete_risk",
      outcome: "tool_error",
      errorMessage: "No risk with id 9.",
    });
  });

  it("logs a method the server does not have as a protocol error", async () => {
    await call({ jsonrpc: "2.0", id: 3, method: "resources/list" });
    expect((await loggedRows())[0]).toMatchObject({
      method: "resources/list",
      outcome: "protocol_error",
    });
  });

  it("logs tools/list", async () => {
    const res = await call({ jsonrpc: "2.0", id: 4, method: "tools/list" });
    expect(res.body.result.tools.length).toBeGreaterThan(0);
    expect((await loggedRows())[0]).toMatchObject({ method: "tools/list", outcome: "success" });
  });

  it("logs a call the access gate refuses as denied", async () => {
    const res = await call(
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "list_use_cases" } },
      { "x-role": "Editor" },
    );
    expect(res.status).toBe(403);
    expect((await loggedRows())[0]).toMatchObject({
      outcome: "denied",
      httpStatus: 403,
      toolName: "list_use_cases",
    });
  });

  it("logs a super admin's deployment tool call without an organization", async () => {
    await call(
      { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "list_organizations" } },
      { "x-super": "true" },
    );
    expect((await loggedRows())[0]).toMatchObject({
      toolName: "list_organizations",
      organizationId: null,
      outcome: "success",
    });
  });

  it("logs nothing for a request without a valid token", async () => {
    const res = await call(
      { jsonrpc: "2.0", id: 7, method: "tools/list" },
      {
        Authorization: "Bearer bad",
      },
    );
    expect(res.status).toBe(401);
    await new Promise((resolve) => setImmediate(resolve));
    expect(insert).not.toHaveBeenCalled();
  });

  it("logs nothing for a notification", async () => {
    await call({ jsonrpc: "2.0", method: "notifications/initialized" });
    await new Promise((resolve) => setImmediate(resolve));
    expect(insert).not.toHaveBeenCalled();
  });

  it("still answers the call when the log cannot be written", async () => {
    insert.mockRejectedValue(new Error("db down"));
    const res = await call({ jsonrpc: "2.0", id: 8, method: "tools/list" });
    expect(res.status).toBe(200);
    expect(res.body.result.tools).toBeDefined();
  });
});
