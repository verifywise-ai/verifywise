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
    "direction",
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

export const TIME_COLUMN: Record<SiemTable, string> = {
  audit_ledger: "occurred_at",
  ai_gateway_spend_logs: "created_at",
  ai_gateway_guardrail_logs: "created_at",
  ai_gateway_mcp_audit_logs: "created_at",
};

/** Fields of the line that are never cut: the common fields and the flags. */
const PROTECTED_FIELDS = new Set([
  "vw_event",
  "schema_version",
  "event_type",
  "deployment",
  "organization_id",
  "source_table",
  "source_id",
  "occurred_at",
  "severity",
  "id",
  "prompt_included",
  "prompt_truncated",
  "fields_truncated",
]);

function toIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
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

/** The cuttable field that takes the most bytes in the line, if any. */
function largestField(event: Record<string, unknown>): string | undefined {
  let best: string | undefined;
  let bestSize = 0;
  for (const [key, value] of Object.entries(event)) {
    if (PROTECTED_FIELDS.has(key) || value === null || value === undefined) continue;
    if (typeof value !== "string" && typeof value !== "object") continue;
    const size = Buffer.byteLength(JSON.stringify(value));
    if (size > bestSize) {
      best = key;
      bestSize = size;
    }
  }
  return best;
}

/**
 * Cuts only as much as the overflow needs, from the largest field first, so a
 * huge `metadata` does not wipe a prompt that would have fitted. Flags are set
 * before the cut so the line they add is counted.
 */
function fitLine(event: Record<string, unknown>): string {
  for (let guard = 0; guard < 20; guard++) {
    const excess = lineBytes(event) - MAX_LINE_BYTES;
    if (excess <= 0) return JSON.stringify(event);
    const field = largestField(event);
    if (field === undefined) break;
    if (field === "request_messages") event.prompt_truncated = true;
    else event.fields_truncated = true;
    const value = event[field];
    const text = typeof value === "string" ? value : JSON.stringify(value);
    const flagged = lineBytes(event) - MAX_LINE_BYTES;
    // Escaping can make a cut byte cost up to six bytes, so cut with margin
    // and let the loop tighten if the line is still over.
    const cut = Math.max(0, Buffer.byteLength(text) - Math.max(flagged, 0) - 16 - guard * 64);
    event[field] = cutBytes(text, cut);
  }
  return JSON.stringify(event);
}

/** A content part `{ type: "text", text }` with its text redacted; other parts as they are. */
function redactPart(part: unknown): unknown {
  return part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string"
    ? { ...part, text: redactSensitiveInfo((part as { text: string }).text) }
    : part;
}

/**
 * Redacts each message's content, keeping the array shape: string content,
 * and the text of each part when content is an array of parts.
 */
function redactMessages(messages: unknown): unknown {
  if (!Array.isArray(messages)) return messages;
  return messages.map((m) => {
    if (!m || typeof m !== "object") return m;
    const content = (m as { content?: unknown }).content;
    if (typeof content === "string") return { ...m, content: redactSensitiveInfo(content) };
    if (Array.isArray(content)) return { ...m, content: content.map(redactPart) };
    return m;
  });
}

/**
 * Agent Control statuses that need a look: a refused call, a tool definition not
 * accepted, or a tool its server no longer offers.
 */
const WARNING_AGENT_STATUSES: ReadonlySet<unknown> = new Set([
  "blocked",
  "approval_denied",
  "tool_new",
  "tool_changed",
  "tool_rejected",
  "tool_removed",
]);

function severityOf(source: SiemSource, row: Record<string, unknown>): "INFO" | "WARNING" {
  if (source === "guardrail_decision" && row.action_taken === "blocked") return "WARNING";
  if (
    (source === "agent_action" || source === "agent_action_final") &&
    WARNING_AGENT_STATUSES.has(row.result_status)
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
    if (input[column] === undefined) continue;
    // The ledger's own event_type must not shadow the common event_type.
    body[table === "audit_ledger" && column === "event_type" ? "ledger_event_type" : column] =
      input[column];
  }

  if (body[timeColumn] !== undefined && body[timeColumn] !== null)
    body[timeColumn] = toIso(body[timeColumn]);
  if (typeof body.entry_hash === "string") body.entry_hash = body.entry_hash.trim();
  if (typeof body.prev_hash === "string") body.prev_hash = body.prev_hash.trim();
  if (table === "ai_gateway_spend_logs" && typeof body.error_message === "string") {
    body.error_message = redactSensitiveInfo(body.error_message).slice(0, MAX_ERROR_CHARS);
  }

  const common: Record<string, unknown> = {
    vw_event: "audit",
    schema_version: 1,
    event_type: source,
    deployment: opts.deployment,
    organization_id: toNumber(row.organization_id),
    source_table: table,
    source_id: toNumber(row.id),
    occurred_at: toIso(row[timeColumn]),
    severity: severityOf(source, row),
  };
  // Common fields win: body goes in first, the common fields are laid over it.
  const event: Record<string, unknown> = { ...body, ...common };

  if (table === "ai_gateway_spend_logs") {
    const messages = row.request_messages;
    if (opts.includePrompts && messages !== null && messages !== undefined) {
      event.request_messages = redactMessages(messages);
      event.prompt_included = true;
    } else {
      event.prompt_included = false;
    }
  }

  return fitLine(event);
}
