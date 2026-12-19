import { redactRowText, redactSensitiveInfo } from "../../utils/logger/redact";
import { BuildEventOptions, SiemSource, SiemTable, SOURCE_TABLE } from "./types";

export * from "./types";

/** Cloud Logging's entry limit; every line stays under it. */
export const MAX_LINE_BYTES = 256_000;
const MAX_ERROR_CHARS = 500;

/**
 * Columns each table sends, one explicit decision per column. `id`,
 * `organization_id` and the time column stay in the body as well as in the
 * common fields, so the body mirrors the row. `request_messages` of the spend
 * table is in neither list: it is sent only when prompts are enabled.
 */
export const SENT_COLUMNS: Record<SiemTable, readonly string[]> = {
  audit_ledger: [
    "id",
    "organization_id",
    "occurred_at",
    "user_id",
    "event_type",
    "action",
    "entity_type",
    "entity_id",
    "field_name",
    "entry_type",
    "description",
    "old_value",
    "new_value",
    "entry_hash",
    "prev_hash",
  ],
  ai_gateway_spend_logs: [
    "id",
    "organization_id",
    "created_at",
    "endpoint_id",
    "virtual_key_id",
    "user_id",
    "provider",
    "model",
    "prompt_tokens",
    "completion_tokens",
    "total_tokens",
    "cost_usd",
    "latency_ms",
    "status_code",
    "error_message",
    "metadata",
    "agent_run_id",
    "agent_run_path",
  ],
  ai_gateway_guardrail_logs: [
    "id",
    "organization_id",
    "created_at",
    "guardrail_id",
    "guardrail_type",
    "action_taken",
    "entity_type",
    "endpoint_id",
    "user_id",
    "execution_time_ms",
  ],
  ai_gateway_mcp_audit_logs: [
    "id",
    "organization_id",
    "created_at",
    "agent_key_id",
    "agent_run_id",
    "agent_run_path",
    "session_id",
    "server_id",
    "tool_name",
    "tool_use_id",
    "arguments",
    "result_summary",
    "result_status",
    "result_truncated",
    "is_error",
    "latency_ms",
    "matched_rule_id",
    "matched_rule_name",
    "metadata",
    "events",
  ],
};

export const NEVER_SENT_COLUMNS: Record<SiemTable, readonly string[]> = {
  audit_ledger: [],
  ai_gateway_spend_logs: ["response_text"],
  ai_gateway_guardrail_logs: ["matched_text"],
  ai_gateway_mcp_audit_logs: ["result_response"],
};

const TIME_COLUMN: Record<SiemTable, string> = {
  audit_ledger: "occurred_at",
  ai_gateway_spend_logs: "created_at",
  ai_gateway_guardrail_logs: "created_at",
  ai_gateway_mcp_audit_logs: "created_at",
};

const TRUNCATABLE_FIELDS = ["arguments", "metadata", "events"] as const;

function toIso(value: unknown): string {
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

function cutBytes(text: string, maxBytes: number): string {
  const buf = Buffer.from(text, "utf8");
  if (buf.length <= maxBytes) return text;
  let end = Math.max(0, maxBytes);
  // Back off to a character boundary: continuation bytes are 10xxxxxx.
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end--;
  return buf.subarray(0, end).toString("utf8");
}

const lineBytes = (event: Record<string, unknown>) => Buffer.byteLength(JSON.stringify(event));

/** Replaces `field` with its serialized text cut until the whole line fits. */
function shrinkField(event: Record<string, unknown>, field: string): void {
  const text =
    typeof event[field] === "string" ? (event[field] as string) : JSON.stringify(event[field]);
  event[field] = "";
  let budget = MAX_LINE_BYTES - lineBytes(event) - 16;
  for (;;) {
    event[field] = cutBytes(text, Math.max(0, budget));
    const excess = lineBytes(event) - MAX_LINE_BYTES;
    if (excess <= 0 || budget <= 0) return;
    budget -= excess + 8;
  }
}

function fitLine(event: Record<string, unknown>, promptField: boolean): string {
  let line = JSON.stringify(event);
  if (Buffer.byteLength(line) <= MAX_LINE_BYTES) return line;

  if (promptField && event.request_messages !== undefined) {
    event.prompt_truncated = true;
    shrinkField(event, "request_messages");
    line = JSON.stringify(event);
    if (Buffer.byteLength(line) <= MAX_LINE_BYTES) return line;
  }
  for (const field of TRUNCATABLE_FIELDS) {
    if (event[field] === undefined || event[field] === null) continue;
    event.fields_truncated = true;
    shrinkField(event, field);
    line = JSON.stringify(event);
    if (Buffer.byteLength(line) <= MAX_LINE_BYTES) return line;
  }
  return line;
}

function severityOf(source: SiemSource, row: Record<string, unknown>): "INFO" | "WARNING" {
  if (source === "guardrail_decision" && row.action_taken === "blocked") return "WARNING";
  if (
    (source === "agent_action" || source === "agent_action_final") &&
    (row.result_status === "blocked" || row.result_status === "approval_denied")
  ) {
    return "WARNING";
  }
  return "INFO";
}

/** One database row to one JSON line (no trailing newline). */
export function buildEvent(
  source: SiemSource,
  row: Record<string, unknown>,
  opts: BuildEventOptions,
): string {
  const table = SOURCE_TABLE[source] as SiemTable;
  const timeColumn = TIME_COLUMN[table];

  const input = table === "audit_ledger" ? redactRowText(row) : row;
  const body: Record<string, unknown> = {};
  for (const column of SENT_COLUMNS[table]) {
    if (input[column] !== undefined) body[column] = input[column];
  }

  if (body[timeColumn] !== undefined && body[timeColumn] !== null)
    body[timeColumn] = toIso(body[timeColumn]);
  if (typeof body.entry_hash === "string") body.entry_hash = body.entry_hash.trim();
  if (typeof body.prev_hash === "string") body.prev_hash = body.prev_hash.trim();
  if (table === "ai_gateway_spend_logs" && typeof body.error_message === "string") {
    body.error_message = redactSensitiveInfo(body.error_message).slice(0, MAX_ERROR_CHARS);
  }

  const event: Record<string, unknown> = {
    vw_event: "audit",
    schema_version: 1,
    event_type: source,
    deployment: opts.deployment,
    organization_id: Number(row.organization_id),
    source_table: table,
    source_id: Number(row.id),
    occurred_at: toIso(row[timeColumn]),
    severity: severityOf(source, row),
    ...body,
  };

  let promptField = false;
  if (table === "ai_gateway_spend_logs") {
    const messages = row.request_messages;
    if (opts.includePrompts && messages !== null && messages !== undefined) {
      event.request_messages = messages;
      event.prompt_included = true;
      promptField = true;
    } else {
      event.prompt_included = false;
    }
  }

  return fitLine(event, promptField);
}
