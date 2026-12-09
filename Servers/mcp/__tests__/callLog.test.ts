import { EventEmitter } from "events";
import type { NextFunction, Request, Response } from "express";

jest.mock("../server", () => ({ DEPLOYMENT_TOOL_NAMES: new Set(["list_organizations"]) }));
jest.mock("../../utils/mcpCallLog.utils", () => ({ insertMcpCallLogsQuery: jest.fn() }));
// The scope a query runs in: "request" until outsideOrganizationScope leaves
// it, then the organization inOrganizationScope sets, or null for none.
let mockScope: number | null | "request" = "request";
jest.mock("../../utils/rlsScope.utils", () => ({
  inOrganizationScope: jest.fn(async (organizationId: number, work: () => Promise<unknown>) => {
    const previous = mockScope;
    mockScope = organizationId;
    try {
      return await work();
    } finally {
      mockScope = previous;
    }
  }),
  outsideOrganizationScope: jest.fn(async (work: () => Promise<unknown>) => {
    const previous = mockScope;
    mockScope = null;
    try {
      return await work();
    } finally {
      mockScope = previous;
    }
  }),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

import {
  argumentsForLog,
  MAX_ARGUMENT_BYTES,
  McpCallRecorder,
  mcpCallRecorderOf,
  recordMcpCalls,
  redactArguments,
  writeMcpCallRows,
} from "../callLog";
import { insertMcpCallLogsQuery, type InsertMcpCallRow } from "../../utils/mcpCallLog.utils";
import { inOrganizationScope, outsideOrganizationScope } from "../../utils/rlsScope.utils";
import logger from "../../utils/logger/fileLogger";

const insert = insertMcpCallLogsQuery as jest.Mock;
const orgScope = inOrganizationScope as jest.Mock;
const outsideScope = outsideOrganizationScope as jest.Mock;

function fakeReq(overrides: Partial<Request> = {}): Request {
  return {
    method: "POST",
    userId: 7,
    organizationId: 3,
    isSuperAdmin: false,
    ip: "203.0.113.9",
    get: (name: string) => (name.toLowerCase() === "user-agent" ? "claude-code/2.1" : undefined),
    ...overrides,
  } as unknown as Request;
}

function fakeRes(statusCode = 200): Response & EventEmitter {
  const res = new EventEmitter() as Response & EventEmitter;
  Object.assign(res, { statusCode, locals: {} });
  return res;
}

const toolCall = (id: number | string, name: string, args: unknown) => ({
  jsonrpc: "2.0",
  id,
  method: "tools/call",
  params: { name, arguments: args },
});

beforeEach(() => {
  jest.clearAllMocks();
  insert.mockResolvedValue(undefined);
});

describe("redactArguments", () => {
  it("replaces secret-looking values at any depth and keeps the rest", () => {
    expect(
      redactArguments({
        email: "a@x.io",
        password: "hunter2",
        nested: { apiKey: "k", items: [{ client_secret: "s", name: "n" }] },
        Authorization: "Bearer t",
        accessToken: "t",
      }),
    ).toEqual({
      email: "a@x.io",
      password: "[redacted]",
      nested: { apiKey: "[redacted]", items: [{ client_secret: "[redacted]", name: "n" }] },
      Authorization: "[redacted]",
      accessToken: "[redacted]",
    });
  });

  it("stops at a fixed depth", () => {
    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 20; i++) deep = { next: deep };
    expect(JSON.stringify(redactArguments(deep))).toContain("[too deep]");
  });
});

describe("argumentsForLog", () => {
  it("keeps small arguments as they are, once redacted", () => {
    expect(argumentsForLog({ riskId: 4, token: "t" })).toEqual({ riskId: 4, token: "[redacted]" });
    expect(argumentsForLog(undefined)).toBeNull();
  });

  it("replaces large arguments with a capped preview", () => {
    const logged = argumentsForLog({ description: "x".repeat(10_000) }) as {
      truncated: boolean;
      bytes: number;
      preview: string;
    };
    expect(logged.truncated).toBe(true);
    expect(logged.bytes).toBeGreaterThan(MAX_ARGUMENT_BYTES);
    expect(Buffer.byteLength(JSON.stringify(logged))).toBeLessThanOrEqual(MAX_ARGUMENT_BYTES);
  });
});

describe("McpCallRecorder", () => {
  it("records a successful tool call with its arguments, client and timing", () => {
    const recorder = new McpCallRecorder(toolCall(1, "list_risks", { status: "open" }));
    recorder.observe({ jsonrpc: "2.0", id: 1, result: { content: [] } });
    const [row] = recorder.rows(fakeReq({ mcpGrantId: 11 }), fakeRes());
    expect(row).toMatchObject({
      organizationId: 3,
      userId: 7,
      authMethod: "oauth",
      oauthGrantId: 11,
      apiTokenId: null,
      method: "tools/call",
      toolName: "list_risks",
      arguments: { status: "open" },
      outcome: "success",
      errorMessage: null,
      httpStatus: 200,
      ipAddress: "203.0.113.9",
      userAgent: "claude-code/2.1",
    });
    expect(row.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("records a tool that failed, with the message it gave the model", () => {
    const recorder = new McpCallRecorder(toolCall(2, "delete_risk", { riskId: 9 }));
    recorder.observe({
      jsonrpc: "2.0",
      id: 2,
      result: { isError: true, content: [{ type: "text", text: "No risk with id 9." }] },
    });
    expect(recorder.rows(fakeReq({ apiTokenId: 5 }), fakeRes())[0]).toMatchObject({
      authMethod: "api_token",
      apiTokenId: 5,
      outcome: "tool_error",
      errorMessage: "No risk with id 9.",
    });
  });

  it("records a JSON-RPC error as a protocol error", () => {
    const recorder = new McpCallRecorder({ jsonrpc: "2.0", id: "a", method: "nope/nope" });
    recorder.observe({
      jsonrpc: "2.0",
      id: "a",
      error: { code: -32601, message: "Method not found" },
    });
    expect(recorder.rows(fakeReq(), fakeRes())[0]).toMatchObject({
      method: "nope/nope",
      toolName: null,
      arguments: null,
      outcome: "protocol_error",
      errorMessage: "Method not found",
    });
  });

  it("records a call the access gate refused as denied", () => {
    const recorder = new McpCallRecorder(toolCall(3, "list_risks", {}));
    expect(recorder.rows(fakeReq({ role: "Editor" }), fakeRes(403))[0]).toMatchObject({
      outcome: "denied",
      httpStatus: 403,
      toolName: "list_risks",
    });
  });

  it("records an unanswered call as failed", () => {
    const recorder = new McpCallRecorder(toolCall(4, "list_risks", {}));
    expect(recorder.rows(fakeReq(), fakeRes(500))[0]).toMatchObject({
      outcome: "failed",
      errorMessage: "HTTP 500",
    });
  });

  it("records each request of a batch, matching responses by id and id type", () => {
    const recorder = new McpCallRecorder([
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      { jsonrpc: "2.0", id: "1", method: "ping" },
      { jsonrpc: "2.0", method: "notifications/initialized" },
    ]);
    recorder.observe({ jsonrpc: "2.0", id: "1", error: { code: 1, message: "bad" } });
    recorder.observe({ jsonrpc: "2.0", id: 1, result: { tools: [] } });
    const rows = recorder.rows(fakeReq(), fakeRes());
    expect(rows.map((r) => [r.method, r.outcome])).toEqual([
      ["tools/list", "success"],
      ["ping", "protocol_error"],
    ]);
  });

  it("records nothing for notifications alone", () => {
    const recorder = new McpCallRecorder({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(recorder.rows(fakeReq(), fakeRes(202))).toEqual([]);
  });

  it("records one row for a body that is not JSON-RPC", () => {
    const recorder = new McpCallRecorder({ hello: "world" });
    expect(recorder.rows(fakeReq(), fakeRes(400))).toEqual([
      expect.objectContaining({ method: null, outcome: "failed", httpStatus: 400 }),
    ]);
  });

  /** So an organization's Admins do not read another organization's details in the arguments. */
  it("logs a super admin's call to a deployment tool without an organization", () => {
    const recorder = new McpCallRecorder([
      toolCall(1, "list_organizations", {}),
      toolCall(2, "list_risks", {}),
    ]);
    const rows = recorder.rows(fakeReq({ isSuperAdmin: true }), fakeRes());
    expect(rows.map((r) => [r.toolName, r.organizationId])).toEqual([
      ["list_organizations", null],
      ["list_risks", 3],
    ]);
  });

  it("keeps an organization Admin's call in their organization, whatever the tool name", () => {
    const recorder = new McpCallRecorder(toolCall(1, "list_organizations", {}));
    expect(recorder.rows(fakeReq(), fakeRes())[0].organizationId).toBe(3);
  });
});

describe("recordMcpCalls", () => {
  const next: NextFunction = jest.fn();

  it("writes the rows once when the response finishes", () => {
    const req = fakeReq({ body: toolCall(1, "list_risks", {}) } as Partial<Request>);
    const res = fakeRes();
    recordMcpCalls(req, res, next);
    expect(next).toHaveBeenCalled();
    mcpCallRecorderOf(res)!.observe({ jsonrpc: "2.0", id: 1, result: {} });
    res.emit("finish");
    res.emit("close");
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0][0][0]).toMatchObject({
      toolName: "list_risks",
      outcome: "success",
    });
  });

  it("writes when the client goes away before the response finishes", () => {
    const req = fakeReq({ body: toolCall(1, "list_risks", {}) } as Partial<Request>);
    const res = fakeRes();
    recordMcpCalls(req, res, next);
    res.emit("close");
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it("writes nothing for a request that never authenticated", () => {
    const req = fakeReq({
      body: toolCall(1, "list_risks", {}),
      userId: undefined,
    } as Partial<Request>);
    const res = fakeRes(401);
    recordMcpCalls(req, res, next);
    res.emit("finish");
    expect(insert).not.toHaveBeenCalled();
  });

  it("ignores GET and DELETE", () => {
    const res = fakeRes(405);
    recordMcpCalls(fakeReq({ method: "GET" }), res, next);
    expect(mcpCallRecorderOf(res)).toBeUndefined();
    res.emit("finish");
    expect(insert).not.toHaveBeenCalled();
  });

  it("logs a failed write instead of throwing", async () => {
    insert.mockRejectedValue(new Error("db down"));
    const req = fakeReq({ body: toolCall(1, "list_risks", {}) } as Partial<Request>);
    const res = fakeRes();
    recordMcpCalls(req, res, next);
    res.emit("finish");
    await new Promise((resolve) => setImmediate(resolve));
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("db down"));
  });
});

describe("writeMcpCallRows", () => {
  const row = (organizationId: number | null, toolName: string): InsertMcpCallRow => ({
    organizationId,
    userId: 7,
    authMethod: "oauth",
    oauthGrantId: 1,
    apiTokenId: null,
    method: "tools/call",
    toolName,
    arguments: null,
    outcome: "success",
    errorMessage: null,
    httpStatus: 200,
    durationMs: 5,
    ipAddress: null,
    userAgent: null,
  });

  /** Each insert call: the organizations of its rows, and the scope it ran in. */
  const writes = () => {
    const seen: Array<{ organizations: Array<number | null>; scope: unknown }> = [];
    insert.mockImplementation(async (rows: InsertMcpCallRow[]) => {
      seen.push({ organizations: rows.map((r) => r.organizationId), scope: mockScope });
    });
    return seen;
  };

  it("writes each organization's rows inside that organization's RLS scope", async () => {
    const seen = writes();
    await writeMcpCallRows([
      row(3, "list_risks"),
      row(null, "list_organizations"),
      row(3, "get_risk"),
    ]);

    expect(outsideScope).toHaveBeenCalledTimes(1);
    expect(orgScope).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(
      expect.arrayContaining([
        { organizations: [3, 3], scope: 3 },
        { organizations: [null], scope: null },
      ]),
    );
    expect(seen).toHaveLength(2);
  });

  it("writes rows without an organization outside the request's scope and any organization's", async () => {
    const seen = writes();
    await writeMcpCallRows([row(null, "list_organizations")]);
    expect(orgScope).not.toHaveBeenCalled();
    expect(seen).toEqual([{ organizations: [null], scope: null }]);
  });

  it("still writes the other organizations' rows when one write fails, and logs the failure", async () => {
    const seen: Array<number | null> = [];
    insert.mockImplementation(async (rows: InsertMcpCallRow[]) => {
      if (rows[0].organizationId === null) throw new Error("row-level security");
      seen.push(rows[0].organizationId);
    });

    await expect(
      writeMcpCallRows([row(null, "list_organizations"), row(3, "list_risks")]),
    ).resolves.toBeUndefined();

    expect(seen).toEqual([3]);
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining("organization none): row-level security"),
    );
  });
});
