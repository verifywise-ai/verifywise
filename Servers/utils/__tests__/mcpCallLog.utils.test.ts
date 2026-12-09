jest.mock("../../database/db", () => ({ sequelize: { query: jest.fn() } }));

import { sequelize } from "../../database/db";
import {
  insertMcpCallLogsQuery,
  listMcpCallLogsQuery,
  listMcpCallToolNamesQuery,
} from "../mcpCallLog.utils";

const query = sequelize.query as unknown as jest.Mock;

beforeEach(() => {
  query.mockReset();
});

describe("listMcpCallLogsQuery", () => {
  it("reads one organization's rows, with every filter as a replacement", async () => {
    query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ total: "4" }]);
    const result = await listMcpCallLogsQuery({
      organizationId: 3,
      outcome: "denied",
      toolName: "list_risks",
      userId: 7,
      limit: 25,
      offset: 50,
    });
    expect(result).toEqual({ rows: [], total: 4 });
    const [sql, options] = query.mock.calls[0];
    expect(sql).toContain(
      "WHERE organization_id = :organizationId AND outcome = :outcome AND tool_name = :toolName AND user_id = :userId",
    );
    expect(sql).toContain("ORDER BY created_at DESC, id DESC");
    expect(options.replacements).toMatchObject({
      organizationId: 3,
      outcome: "denied",
      toolName: "list_risks",
      userId: 7,
      limit: 25,
      offset: 50,
    });
    // The count applies the same filters.
    expect(query.mock.calls[1][0]).toContain("WHERE organization_id = :organizationId AND outcome");
  });

  /** The deployment-wide rows are only those without an organization, never every row. */
  it("reads only rows without an organization for the deployment scope", async () => {
    query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ total: "0" }]);
    await listMcpCallLogsQuery({ organizationId: null, limit: 25, offset: 0 });
    expect(query.mock.calls[0][0]).toContain("WHERE organization_id IS NULL");
    expect(query.mock.calls[1][0]).toContain("WHERE organization_id IS NULL");
  });
});

describe("listMcpCallToolNamesQuery", () => {
  it("lists the tool names of one tenancy", async () => {
    query.mockResolvedValueOnce([{ tool_name: "a" }, { tool_name: "b" }]);
    expect(await listMcpCallToolNamesQuery(3)).toEqual(["a", "b"]);
    expect(query.mock.calls[0][0]).toContain("organization_id = :organizationId");

    query.mockResolvedValueOnce([]);
    await listMcpCallToolNamesQuery(null);
    expect(query.mock.calls[1][0]).toContain("organization_id IS NULL");
  });
});

describe("insertMcpCallLogsQuery", () => {
  it("writes each row, with the arguments as JSON and snapshots looked up in SQL", async () => {
    query.mockResolvedValue([]);
    await insertMcpCallLogsQuery([
      {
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
        durationMs: 12,
        ipAddress: "203.0.113.9",
        userAgent: "ua",
      },
    ]);
    const [sql, options] = query.mock.calls[0];
    expect(sql).toContain("INSERT INTO mcp_call_logs");
    expect(sql).toContain("FROM oauth_grants g");
    expect(options.replacements.arguments).toBe('{"status":"open"}');
  });
});
