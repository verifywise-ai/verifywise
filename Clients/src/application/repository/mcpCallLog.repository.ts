import { apiServices } from "../../infrastructure/api/networkServices";
import type { McpCallPage, McpCallQuery } from "../../domain/types/McpCallLog";

/** Calls to the MCP server, newest first (GET /api/v1/mcp-calls). */
export async function getMcpCalls(query: McpCallQuery): Promise<McpCallPage> {
  const response = await apiServices.get("/v1/mcp-calls", {
    scope: query.scope,
    page: query.page,
    pageSize: query.pageSize,
    ...(query.outcome ? { outcome: query.outcome } : {}),
    ...(query.tool ? { tool: query.tool } : {}),
  });
  return (response.data as { data: McpCallPage }).data;
}
