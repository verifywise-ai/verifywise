import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import { translateError } from "../utils/i18n.utils";
import logger, { logStructured } from "../utils/logger/fileLogger";
import { isMcpOrganizationAdmin } from "../middleware/mcpAccess.middleware";
import {
  listMcpCallLogsQuery,
  listMcpCallToolNamesQuery,
  MCP_CALL_OUTCOMES,
  type McpCallLogRow,
  type McpCallOutcome,
} from "../utils/mcpCallLog.utils";

const FILE = "mcpCallLog.ctrl.ts";

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;
/** The last page that can be asked for: keeps the offset a small number. */
export const MAX_PAGE = 10_000;

/** A tool name as the MCP server registers them: lowercase words joined by "_". */
const TOOL_NAME = /^[a-z][a-z0-9_]{0,127}$/;

const single = (value: unknown): string | undefined =>
  typeof value === "string" ? value : Array.isArray(value) ? String(value[0]) : undefined;

/** A positive integer from a query string, the fallback when absent, null when invalid. */
function positiveInt(value: unknown, fallback: number | undefined): number | null | undefined {
  const raw = single(value);
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function toEntry(row: McpCallLogRow) {
  return {
    id: Number(row.id),
    createdAt: row.created_at,
    user: { id: row.user_id, email: row.user_email },
    authMethod: row.auth_method,
    clientName: row.client_name,
    apiTokenName: row.api_token_name,
    method: row.method,
    toolName: row.tool_name,
    arguments: row.arguments ?? null,
    outcome: row.outcome,
    errorMessage: row.error_message,
    httpStatus: row.http_status,
    durationMs: row.duration_ms,
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
  };
}

/**
 * GET /api/v1/mcp-calls
 *
 * Calls to the MCP server (mcp/callLog.ts), newest first.
 *
 * scope=organization (default): the calls made with tokens for the caller's
 * organization; the organization's Admins only, the same people who may
 * connect a client there. scope=deployment: the calls without an organization
 * (a pure super admin's, and every super admin's calls to the deployment
 * tools); super admins only.
 *
 * Query: outcome, tool (a tool name), userId, page (1 to 10,000, default 1),
 * pageSize (1 to 100, default 25). The response also lists the tool names
 * that have calls, for the tool filter.
 */
export async function listMcpCalls(req: Request, res: Response) {
  const fn = "listMcpCalls";
  const scope = single(req.query.scope) ?? "organization";
  if (scope !== "organization" && scope !== "deployment") {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid scope")));
  }

  let organizationId: number | null;
  if (scope === "deployment") {
    if (req.isSuperAdmin !== true) {
      return res.status(403).json(STATUS_CODE[403](req.t!("Not allowed to access")));
    }
    organizationId = null;
  } else {
    if (!isMcpOrganizationAdmin(req) || !req.organizationId) {
      return res
        .status(403)
        .json(STATUS_CODE[403](req.t!("Access restricted to Admins and super admins")));
    }
    organizationId = req.organizationId;
  }

  const page = positiveInt(req.query.page, 1);
  const pageSize = positiveInt(req.query.pageSize, DEFAULT_PAGE_SIZE);
  const userId = positiveInt(req.query.userId, undefined);
  const outcome = single(req.query.outcome)?.trim() || undefined;
  const toolName = single(req.query.tool)?.trim() || undefined;

  if (page === null || page === undefined || page > MAX_PAGE) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid page")));
  }
  if (pageSize === null || pageSize === undefined || pageSize > MAX_PAGE_SIZE) {
    return res
      .status(400)
      .json(
        STATUS_CODE[400](req.t!("Page size must be between 1 and {max}", { max: MAX_PAGE_SIZE })),
      );
  }
  if (userId === null) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid user id")));
  }
  if (outcome !== undefined && !(MCP_CALL_OUTCOMES as readonly string[]).includes(outcome)) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid outcome")));
  }
  if (toolName !== undefined && !TOOL_NAME.test(toolName)) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid tool name")));
  }

  logStructured("processing", `listing MCP calls (${scope})`, fn, FILE);
  try {
    const [{ rows, total }, tools] = await Promise.all([
      listMcpCallLogsQuery({
        organizationId,
        outcome: outcome as McpCallOutcome | undefined,
        toolName,
        userId,
        limit: pageSize,
        offset: (page - 1) * pageSize,
      }),
      listMcpCallToolNamesQuery(organizationId),
    ]);
    logStructured("successful", `listed ${rows.length} of ${total} MCP calls`, fn, FILE);
    return res.status(200).json(
      STATUS_CODE[200]({
        entries: rows.map(toEntry),
        total,
        page,
        pageSize,
        tools,
      }),
    );
  } catch (error) {
    logStructured("error", "failed to list MCP calls", fn, FILE);
    logger.error(`❌ Error in ${fn}:`, error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}
