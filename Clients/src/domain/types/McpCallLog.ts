/** How a call to the MCP server ended (Servers/mcp/callLog.ts). */
export type McpCallOutcome = "success" | "tool_error" | "protocol_error" | "denied" | "failed";

/** How the call was authenticated: an MCP sign-in, an API token, or a console session. */
export type McpCallAuthMethod = "oauth" | "api_token" | "session";

/** Whose calls: the session's organization (its Admins), or the deployment-wide ones (super admins). */
export type McpCallLogScope = "organization" | "deployment";

/** One JSON-RPC request to /api/mcp. */
export interface McpCallEntry {
  id: number;
  createdAt: string;
  user: { id: number | null; email: string | null };
  authMethod: McpCallAuthMethod;
  /** The signed-in client's name, as it was when the call was made. */
  clientName: string | null;
  apiTokenName: string | null;
  /** The JSON-RPC method, e.g. "tools/call"; null when the body was not JSON-RPC. */
  method: string | null;
  toolName: string | null;
  /** The tool's arguments, secrets redacted; a preview object when they were too large. */
  arguments: unknown;
  outcome: McpCallOutcome;
  errorMessage: string | null;
  httpStatus: number | null;
  durationMs: number | null;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface McpCallQuery {
  scope: McpCallLogScope;
  page: number;
  pageSize: number;
  outcome?: McpCallOutcome;
  tool?: string;
}

export interface McpCallPage {
  entries: McpCallEntry[];
  total: number;
  page: number;
  pageSize: number;
  /** The tool names that have calls, for the tool filter. */
  tools: string[];
}
