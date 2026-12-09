import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getMcpCalls } from "../repository/mcpCallLog.repository";
import type { McpCallQuery } from "../../domain/types/McpCallLog";

export const mcpCallKeys = {
  all: ["mcp-calls"] as const,
  list: (query: McpCallQuery) => [...mcpCallKeys.all, query] as const,
};

/**
 * One page of the MCP call log. The previous page stays on screen while the
 * next one loads, so paging and filtering do not flash empty.
 */
export function useMcpCalls(query: McpCallQuery, enabled = true) {
  return useQuery({
    queryKey: mcpCallKeys.list(query),
    queryFn: () => getMcpCalls(query),
    placeholderData: keepPreviousData,
    enabled,
  });
}
