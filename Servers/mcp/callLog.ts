/**
 * @fileoverview The MCP call log: one row per JSON-RPC request to /api/mcp
 *
 * recordMcpCalls runs on the /api/mcp router before authentication. It reads
 * the requests in the body; routes/mcp.route.ts shows the recorder every
 * response the transport sends (observeMcpResponses), which carries each
 * request's outcome: a result (for tools/call, possibly isError: the tool
 * failed and told the model why), or a JSON-RPC error. When the response is
 * finished, one row per request is written to mcp_call_logs.
 *
 * What is logged:
 * - every request (a message with a method and an id) from an authenticated
 *   user, including those the access gate refuses (outcome "denied");
 * - not notifications, which are not calls and have no outcome;
 * - not requests that fail authentication: there is no user to attribute
 *   them to, and logging them would let anyone write rows;
 * - not GET or DELETE, which this stateless server answers with 405.
 *
 * Tool arguments are stored with secret-looking values redacted and capped
 * at MAX_ARGUMENT_BYTES; tool results are never stored.
 *
 * Writing the log never fails or delays the call: rows are written after the
 * response is sent, and a failed write is logged.
 *
 * @module mcp/callLog
 */

import type { NextFunction, Request, Response } from "express";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import logger from "../utils/logger/fileLogger";
import {
  insertMcpCallLogsQuery,
  type InsertMcpCallRow,
  type McpAuthMethod,
  type McpCallOutcome,
} from "../utils/mcpCallLog.utils";
import { inOrganizationScope, outsideOrganizationScope } from "../utils/rlsScope.utils";
import { DEPLOYMENT_TOOL_NAMES } from "./server";

/** The most of a call's arguments kept, as JSON. */
export const MAX_ARGUMENT_BYTES = 4096;
/** How deep redaction walks; anything deeper is replaced. */
const MAX_ARGUMENT_DEPTH = 8;
const REDACTED = "[redacted]";

/** Argument names whose values are credentials, matched anywhere in the name. */
const SECRET_KEY =
  /pass(word|phrase)?|secret|token|api[-_]?key|authori[sz]ation|cookie|credential|private[-_]?key/i;

/** A copy of the value with every secret-looking property replaced. */
export function redactArguments(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_ARGUMENT_DEPTH) return "[too deep]";
  if (Array.isArray(value)) return value.map((item) => redactArguments(item, depth + 1));
  const copy: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    copy[key] = SECRET_KEY.test(key) ? REDACTED : redactArguments(item, depth + 1);
  }
  return copy;
}

/** The arguments as stored: redacted, and replaced by a preview when too large. */
export function argumentsForLog(value: unknown): unknown {
  if (value === undefined) return null;
  const redacted = redactArguments(value);
  const json = JSON.stringify(redacted) ?? "null";
  const bytes = Buffer.byteLength(json, "utf8");
  if (bytes <= MAX_ARGUMENT_BYTES) return redacted;
  return {
    truncated: true,
    bytes,
    preview: Buffer.from(json, "utf8")
      .subarray(0, MAX_ARGUMENT_BYTES - 256)
      .toString("utf8"),
  };
}

interface Call {
  method: string;
  toolName: string | null;
  arguments: unknown;
  outcome?: McpCallOutcome;
  errorMessage?: string | null;
  finishedAt?: number;
}

type JsonRpcId = string | number;

/** A request id as a map key: 1 and "1" are different requests. */
const keyOf = (id: JsonRpcId) => `${typeof id}:${id}`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** The text a failed tool returned for the model, which says what went wrong. */
function toolErrorText(result: Record<string, unknown>): string | null {
  const content = Array.isArray(result.content) ? result.content : [];
  const text = content.find(
    (item): item is { type: "text"; text: string } =>
      isRecord(item) && item.type === "text" && typeof item.text === "string",
  );
  return text?.text ?? null;
}

/** The calls of one HTTP request to /api/mcp, and how each one ended. */
export class McpCallRecorder {
  private readonly startedAt = Date.now();
  private readonly calls = new Map<string, Call>();
  /** True when the body held nothing this recorder understood as JSON-RPC. */
  private readonly unreadable: boolean;

  constructor(body: unknown) {
    const messages = Array.isArray(body) ? body : [body];
    let understood = 0;
    for (const message of messages) {
      if (!isRecord(message) || typeof message.method !== "string") continue;
      understood++;
      const id = message.id;
      if (typeof id !== "string" && typeof id !== "number") continue; // a notification
      const params = isRecord(message.params) ? message.params : {};
      const isToolCall = message.method === "tools/call";
      this.calls.set(keyOf(id), {
        method: message.method,
        toolName: isToolCall && typeof params.name === "string" ? params.name : null,
        arguments: isToolCall ? argumentsForLog(params.arguments) : null,
      });
    }
    this.unreadable = understood === 0;
  }

  /** Called with each message the transport sends back. */
  observe(message: JSONRPCMessage): void {
    if (!isRecord(message) || !("id" in message)) return;
    const id = (message as { id?: unknown }).id;
    if (typeof id !== "string" && typeof id !== "number") return;
    const call = this.calls.get(keyOf(id));
    if (!call || call.outcome) return;
    call.finishedAt = Date.now();
    if ("error" in message && isRecord(message.error)) {
      call.outcome = "protocol_error";
      call.errorMessage = typeof message.error.message === "string" ? message.error.message : null;
    } else if ("result" in message && isRecord(message.result) && message.result.isError === true) {
      call.outcome = "tool_error";
      call.errorMessage = toolErrorText(message.result);
    } else {
      call.outcome = "success";
    }
  }

  /** One row per request, for the user the request was authenticated as. */
  rows(req: Request, res: Response): InsertMcpCallRow[] {
    const endedAt = Date.now();
    const status = res.statusCode;
    const authMethod: McpAuthMethod =
      req.mcpGrantId !== undefined
        ? "oauth"
        : req.apiTokenId !== undefined
          ? "api_token"
          : "session";
    // A call that never reached the server: refused by the gate, or failed.
    const unanswered = (): { outcome: McpCallOutcome; errorMessage: string | null } =>
      status === 403
        ? { outcome: "denied", errorMessage: "Not allowed to use the MCP server" }
        : { outcome: "failed", errorMessage: status >= 400 ? `HTTP ${status}` : "No response" };

    const base = {
      userId: req.userId!,
      authMethod,
      oauthGrantId: req.mcpGrantId ?? null,
      apiTokenId: req.apiTokenId ?? null,
      httpStatus: status,
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent") ?? null,
    };
    const organizationFor = (toolName: string | null) =>
      req.isSuperAdmin === true && toolName !== null && DEPLOYMENT_TOOL_NAMES.has(toolName)
        ? null
        : (req.organizationId ?? null);

    if (this.calls.size === 0) {
      if (!this.unreadable) return []; // notifications only
      return [
        {
          ...base,
          organizationId: req.organizationId ?? null,
          method: null,
          toolName: null,
          arguments: null,
          ...unanswered(),
          durationMs: endedAt - this.startedAt,
        },
      ];
    }

    return [...this.calls.values()].map((call) => ({
      ...base,
      organizationId: organizationFor(call.toolName),
      method: call.method,
      toolName: call.toolName,
      arguments: call.arguments,
      ...(call.outcome
        ? { outcome: call.outcome, errorMessage: call.errorMessage ?? null }
        : unanswered()),
      durationMs: (call.finishedAt ?? endedAt) - this.startedAt,
    }));
  }
}

/**
 * Write the rows of one request, each organization's in its own RLS scope
 * (app.current_org), as the table's tenant_isolation policy requires once RLS
 * enforcement is on. The write runs after the response, when the request's
 * own RLS transaction may already be committed, so it leaves that scope
 * first. Rows without an organization are written unscoped: they belong to
 * the super-admin flows that rls-rollout.md routes through the owner role,
 * so with enforcement on and no such role their write fails.
 *
 * Each organization's rows are written on their own: one that fails is
 * logged and does not keep the others out of their logs. Never rejects.
 */
export async function writeMcpCallRows(rows: InsertMcpCallRow[]): Promise<void> {
  const byOrganization = new Map<number | null, InsertMcpCallRow[]>();
  for (const row of rows) {
    const group = byOrganization.get(row.organizationId) ?? [];
    group.push(row);
    byOrganization.set(row.organizationId, group);
  }
  await outsideOrganizationScope(async () => {
    for (const [organizationId, group] of byOrganization) {
      try {
        if (organizationId === null) {
          await insertMcpCallLogsQuery(group);
        } else {
          await inOrganizationScope(organizationId, () => insertMcpCallLogsQuery(group));
        }
      } catch (error) {
        logger.error(
          `❌ Could not write the MCP call log (organization ${organizationId ?? "none"}): ${
            (error as Error).message
          }`,
        );
      }
    }
  });
}

const RECORDER = "mcpCallRecorder";

/** The recorder of this request, for the handler to show responses to. */
export function mcpCallRecorderOf(res: Response): McpCallRecorder | undefined {
  return res.locals[RECORDER] as McpCallRecorder | undefined;
}

/** Middleware for the /api/mcp router; mount it before authentication. */
export function recordMcpCalls(req: Request, res: Response, next: NextFunction) {
  if (req.method !== "POST") return next();
  const recorder = new McpCallRecorder(req.body);
  res.locals[RECORDER] = recorder;

  let written = false;
  const write = () => {
    if (written) return;
    written = true;
    // No user: authentication failed, and there is nobody to attribute it to.
    if (req.userId === undefined) return;
    const rows = recorder.rows(req, res);
    if (rows.length === 0) return;
    // Logs its own failures and never rejects.
    void writeMcpCallRows(rows);
  };
  // finish: the response went out; close: the client went away first.
  res.on("finish", write);
  res.on("close", write);
  next();
}
