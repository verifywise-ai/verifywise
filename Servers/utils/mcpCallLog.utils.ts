/**
 * SQL for the MCP call log (table mcp_call_logs, written by mcp/callLog.ts).
 *
 * Tenancy is organization_id, the organization of the token that made the
 * call; null for a pure super admin. Every read names it: an organization's
 * Admins read their organization's rows, a pure super admin the rows without
 * one. See docs/technical/security/tenant-isolation.md.
 */

import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../database/db";

export const MCP_CALL_OUTCOMES = [
  "success",
  "tool_error",
  "protocol_error",
  "denied",
  "failed",
] as const;
export type McpCallOutcome = (typeof MCP_CALL_OUTCOMES)[number];

export type McpAuthMethod = "oauth" | "api_token" | "session";

export interface InsertMcpCallRow {
  organizationId: number | null;
  userId: number;
  authMethod: McpAuthMethod;
  oauthGrantId: number | null;
  apiTokenId: number | null;
  method: string | null;
  toolName: string | null;
  /** Already redacted and capped (mcp/callLog.ts). */
  arguments: unknown;
  outcome: McpCallOutcome;
  errorMessage: string | null;
  httpStatus: number | null;
  durationMs: number | null;
  ipAddress: string | null;
  userAgent: string | null;
}

/**
 * Insert one row per call. The user's email, the connection's client name and
 * the API token's name are copied in the same statement, so a row keeps them
 * after the account, connection or token is gone. Text is cut to the column
 * widths: a long value must not lose the entry.
 *
 * Without a transaction the statement runs in the caller's RLS scope
 * (writeMcpCallRows in mcp/callLog.ts sets it per organization).
 */
export async function insertMcpCallLogsQuery(
  rows: InsertMcpCallRow[],
  transaction?: Transaction,
): Promise<void> {
  for (const row of rows) {
    await sequelize.query(
      `INSERT INTO mcp_call_logs (
         organization_id, user_id, user_email, auth_method, oauth_grant_id, client_name,
         api_token_id, api_token_name, method, tool_name, arguments, outcome, error_message,
         http_status, duration_ms, ip_address, user_agent
       )
       SELECT :organizationId, :userId,
              LEFT((SELECT u.email FROM users u WHERE u.id = :userId), 255),
              :authMethod, :oauthGrantId,
              LEFT((SELECT c.client_info->>'client_name'
                      FROM oauth_grants g
                      JOIN oauth_clients c ON c.client_id = g.client_id
                     WHERE g.id = :oauthGrantId), 255),
              :apiTokenId,
              LEFT((SELECT t.name FROM api_tokens t WHERE t.id = :apiTokenId), 255),
              LEFT(CAST(:method AS VARCHAR), 128), LEFT(CAST(:toolName AS VARCHAR), 128),
              CAST(:arguments AS JSONB), :outcome,
              LEFT(CAST(:errorMessage AS VARCHAR), 1000),
              :httpStatus, :durationMs,
              LEFT(CAST(:ipAddress AS VARCHAR), 64), LEFT(CAST(:userAgent AS VARCHAR), 512)`,
      {
        replacements: {
          organizationId: row.organizationId,
          userId: row.userId,
          authMethod: row.authMethod,
          oauthGrantId: row.oauthGrantId,
          apiTokenId: row.apiTokenId,
          method: row.method,
          toolName: row.toolName,
          arguments: row.arguments === undefined ? null : JSON.stringify(row.arguments),
          outcome: row.outcome,
          errorMessage: row.errorMessage,
          httpStatus: row.httpStatus,
          durationMs: row.durationMs,
          ipAddress: row.ipAddress,
          userAgent: row.userAgent,
        },
        transaction,
      },
    );
  }
}

export interface McpCallLogRow {
  id: string;
  created_at: string;
  user_id: number | null;
  user_email: string | null;
  auth_method: McpAuthMethod;
  client_name: string | null;
  api_token_name: string | null;
  method: string | null;
  tool_name: string | null;
  arguments: unknown;
  outcome: McpCallOutcome;
  error_message: string | null;
  http_status: number | null;
  duration_ms: number | null;
  ip_address: string | null;
  user_agent: string | null;
}

export interface ListMcpCallFilters {
  /** The tenancy of the read: an organization, or null for a pure super admin's own rows. */
  organizationId: number | null;
  outcome?: McpCallOutcome;
  toolName?: string;
  userId?: number;
  limit: number;
  offset: number;
}

function whereClause(filters: ListMcpCallFilters): string {
  const conditions = [
    filters.organizationId === null
      ? "organization_id IS NULL"
      : "organization_id = :organizationId",
  ];
  if (filters.outcome !== undefined) conditions.push("outcome = :outcome");
  if (filters.toolName !== undefined) conditions.push("tool_name = :toolName");
  if (filters.userId !== undefined) conditions.push("user_id = :userId");
  return `WHERE ${conditions.join(" AND ")}`;
}

/** One page, newest first, and the total that matches the filters. */
export async function listMcpCallLogsQuery(
  filters: ListMcpCallFilters,
): Promise<{ rows: McpCallLogRow[]; total: number }> {
  const where = whereClause(filters);
  const replacements = {
    organizationId: filters.organizationId,
    outcome: filters.outcome ?? null,
    toolName: filters.toolName ?? null,
    userId: filters.userId ?? null,
    limit: filters.limit,
    offset: filters.offset,
  };

  const rows = await sequelize.query<McpCallLogRow>(
    `SELECT id, created_at, user_id, user_email, auth_method, client_name, api_token_name,
            method, tool_name, arguments, outcome, error_message, http_status, duration_ms,
            ip_address, user_agent
       FROM mcp_call_logs
       ${where}
      ORDER BY created_at DESC, id DESC
      LIMIT :limit OFFSET :offset`,
    { replacements, type: QueryTypes.SELECT },
  );
  const [count] = await sequelize.query<{ total: string }>(
    `SELECT COUNT(*) AS total FROM mcp_call_logs ${where}`,
    { replacements, type: QueryTypes.SELECT },
  );
  return { rows, total: Number(count?.total ?? 0) };
}

/** The tool names that have calls in this tenancy, for the tool filter. */
export async function listMcpCallToolNamesQuery(organizationId: number | null): Promise<string[]> {
  const rows = await sequelize.query<{ tool_name: string }>(
    `SELECT DISTINCT tool_name
       FROM mcp_call_logs
      WHERE ${organizationId === null ? "organization_id IS NULL" : "organization_id = :organizationId"}
        AND tool_name IS NOT NULL
      ORDER BY tool_name`,
    { replacements: { organizationId }, type: QueryTypes.SELECT },
  );
  return rows.map((row) => row.tool_name);
}
