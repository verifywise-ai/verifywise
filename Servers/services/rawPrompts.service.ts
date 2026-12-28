/**
 * Original AI Gateway prompts for the person who may read them.
 *
 * The gateway keeps and decrypts them; this backend checks the permission and
 * writes the audit ledger entry before a text is passed on. Nothing of a prompt
 * goes into an error or a log line here.
 */

import { CustomException, ForbiddenException } from "../domain.layer/exceptions/custom.exception";
import { AiGatewayError, aiGatewayRequest } from "../utils/aiGatewayInternal.utils";
import { userHoldsPermissionNow } from "../utils/rolePermissions.utils";
import { readWithLedgerRecord } from "./sensitiveRead.service";

const PATH = "/internal/raw-prompts";

/** As long as the general gateway proxy waits: a narrow filter can search many rows. */
const LIST_TIMEOUT_MS = 30_000;
/** The gateway opens one prompt at a time, so a large one may first have to wait. */
const READ_TIMEOUT_MS = 60_000;

/** The largest id the ledger's entity_id column holds; the gateway's ids can grow past it. */
const MAX_LEDGER_ID = 2 ** 31 - 1;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What the routes can answer instead of a result: code -> [status, message]. */
export const RAW_PROMPT_ERRORS = {
  invalid_reference: [400, "This is not the reference of an original prompt"],
  invalid_log_id: [400, "The log id has to be a positive whole number"],
  invalid_filter: [400, "One of the filters is not valid"],
  not_stored: [404, "The original was not stored"],
  removed_by_retention: [404, "This call is older than the originals that are still kept"],
  store_off: [409, "The store of original prompts is off"],
  unreadable: [409, "The original does not open with the keys of the AI Gateway"],
  audit_ledger_off: [
    409,
    "The organization's audit ledger is off. Every read of an original prompt is recorded in it, so turn it on first",
  ],
  audit_ledger_unavailable: [
    503,
    "The read could not be recorded in the audit ledger, so the original is not shown. Try again",
  ],
  permission_check_failed: [503, "Your permission could not be checked. Try again"],
  ai_gateway_unavailable: [502, "The AI Gateway cannot be reached. Try again"],
  ai_gateway_timeout: [504, "The AI Gateway took too long to answer. Try again"],
  ai_gateway_error: [502, "The AI Gateway gave an unexpected answer"],
} as const satisfies Record<string, readonly [number, string]>;

export type RawPromptErrorCode = keyof typeof RAW_PROMPT_ERRORS;

/** The refusals of the gateway that are passed on. */
const GATEWAY_REFUSALS: readonly RawPromptErrorCode[] = [
  "not_stored",
  "removed_by_retention",
  "store_off",
  "unreadable",
];

export class RawPromptError extends CustomException {
  declare readonly code: RawPromptErrorCode;

  constructor(code: RawPromptErrorCode, cause?: unknown) {
    const [statusCode, message] = RAW_PROMPT_ERRORS[code];
    super(message, { statusCode, code, cause: cause as Error });
    Object.setPrototypeOf(this, RawPromptError.prototype);
  }
}

/** Who asks, all of it from the token. */
export interface RawPromptReader {
  organizationId: number;
  userId: number;
  requestId?: string;
}

const ROW_FIELDS = [
  "id",
  "ref",
  "requested_at",
  "source",
  "model",
  "agent_run_id",
  "guardrail_outcome",
  "incomplete",
  "endpoint_id",
  "endpoint_name",
  "virtual_key_id",
  "virtual_key_name",
  "user_id",
  "user_name",
] as const;

export type RawPromptRow = Record<(typeof ROW_FIELDS)[number], unknown>;

export interface RawPrompt {
  id: number;
  ref: string;
  requested_at: string;
  /** Stays after the endpoint is deleted. null when the call was stored without one. */
  endpoint_id: number | null;
  /** null once the endpoint is deleted. */
  endpoint_name: string | null;
  incomplete: boolean;
  guardrail_outcome: string;
  messages: unknown;
  template_values: unknown;
}

const FILTERS = ["endpoint_id", "outcome", "from", "to", "before_id", "limit"] as const;

/**
 * Throws ForbiddenException unless the person may read originals, as stored now and not as
 * cached.
 */
export async function requireReadPermission(reader: RawPromptReader): Promise<void> {
  let holds: boolean;
  try {
    holds = await userHoldsPermissionNow(
      reader.userId,
      reader.organizationId,
      "gatewayRawPrompts.read",
    );
  } catch (error) {
    throw new RawPromptError("permission_check_failed", error);
  }
  if (!holds) throw new ForbiddenException("Access denied");
}

/** Calls the gateway for `reader`; `invalid` is the code for input that it refuses. */
async function askGateway(
  reader: RawPromptReader,
  invalid: RawPromptErrorCode,
  method: string,
  path: string,
  options: { timeoutMs: number; body?: object },
): Promise<any> {
  try {
    // Without the role: the gateway has no use for it here, and the name of a
    // custom role can hold characters that no header can.
    return await aiGatewayRequest(method, path, { ...options, ...reader, confidential: true });
  } catch (error) {
    if (!(error instanceof AiGatewayError)) {
      const timedOut = (error as Error)?.name === "TimeoutError";
      throw new RawPromptError(timedOut ? "ai_gateway_timeout" : "ai_gateway_unavailable", error);
    }
    const code = (error.body as { detail?: { code?: string } } | undefined)?.detail?.code;
    const refusal = GATEWAY_REFUSALS.find((known) => known === code);
    if (refusal && RAW_PROMPT_ERRORS[refusal][0] === error.status) {
      throw new RawPromptError(refusal, error);
    }
    // Not passed on as it is: a 401 about the internal key would sign the person out.
    throw new RawPromptError(
      error.status === 400 || error.status === 422 ? invalid : "ai_gateway_error",
      error,
    );
  }
}

/** The stored prompts, newest first, without their text. Not recorded in the ledger. */
export async function listPrompts(
  reader: RawPromptReader,
  query: Record<string, unknown>,
): Promise<{
  rows: RawPromptRow[];
  next_before_id: number | null;
  endpoints?: { id: number; name: string }[];
}> {
  const filters = new URLSearchParams();
  for (const name of FILTERS) {
    const value = query[name];
    if (value === undefined) continue;
    if (typeof value !== "string") throw new RawPromptError("invalid_filter");
    filters.set(name, value);
  }
  const path = filters.size > 0 ? `${PATH}?${filters}` : PATH;
  const answer = await askGateway(reader, "invalid_filter", "GET", path, {
    timeoutMs: LIST_TIMEOUT_MS,
  });
  if (!Array.isArray(answer?.rows)) throw new RawPromptError("ai_gateway_error");
  return {
    // Field by field, so that a text can never come along.
    rows: answer.rows.map((row: any) =>
      Object.fromEntries(ROW_FIELDS.map((field) => [field, row?.[field]])),
    ),
    next_before_id: answer.next_before_id ?? null,
    // The choices of the endpoint filter, on the first page only.
    ...(Array.isArray(answer.endpoints) && {
      endpoints: answer.endpoints.map((e: any) => ({ id: e?.id, name: e?.name })),
    }),
  };
}

/** The answer as a prompt, when it is the one asked for and has what the entry needs. */
function asPrompt(answer: any, ref: string): RawPrompt {
  const complete =
    Number.isSafeInteger(answer?.id) &&
    answer.id > 0 &&
    answer.ref === ref &&
    typeof answer.requested_at === "string" &&
    !Number.isNaN(Date.parse(answer.requested_at)) &&
    (Number.isSafeInteger(answer.endpoint_id) || answer.endpoint_id === null) &&
    (typeof answer.endpoint_name === "string" || answer.endpoint_name === null) &&
    answer.messages !== undefined;
  if (!complete) throw new RawPromptError("ai_gateway_error");
  const { id, requested_at, endpoint_id, endpoint_name, incomplete, guardrail_outcome } = answer;
  const { messages, template_values } = answer;
  return {
    id,
    ref,
    requested_at,
    endpoint_id,
    endpoint_name,
    incomplete,
    guardrail_outcome,
    messages,
    template_values,
  };
}

/** The prompt's endpoint for the ledger entry: its id, then its name. */
function describeEndpoint({ endpoint_id, endpoint_name }: RawPrompt): string {
  return ["endpoint", endpoint_id, endpoint_name ?? "since deleted"]
    .filter((part) => part !== null)
    .join(" ");
}

/**
 * One original prompt, answered only once the ledger has an entry for the reading. The entry
 * describes the prompt the gateway sent, not what was asked for.
 *
 * The gateway can take up to READ_TIMEOUT_MS, so the permission is checked again after its
 * answer. A person who has lost it by then gets no text, and no entry is written. A person
 * whose connection has closed by then still counts as having read the prompt.
 */
export async function readPrompt(
  reader: RawPromptReader,
  reference: string,
  logId: unknown,
): Promise<RawPrompt> {
  // Before it goes into a path: ".." in it would reach other routes with the internal key.
  const ref = reference.toLowerCase();
  if (!UUID.test(ref)) throw new RawPromptError("invalid_reference");
  const hasLogId = logId !== undefined && logId !== null;
  if (hasLogId && !(Number.isSafeInteger(logId) && (logId as number) > 0)) {
    throw new RawPromptError("invalid_log_id");
  }

  try {
    return await readWithLedgerRecord({
      organizationId: reader.organizationId,
      ledgerOff: () => new RawPromptError("audit_ledger_off"),
      read: async () => {
        const answer = await askGateway(reader, "invalid_log_id", "POST", `${PATH}/${ref}/open`, {
          timeoutMs: READ_TIMEOUT_MS,
          body: hasLogId ? { log_id: logId } : {},
        });
        const prompt = asPrompt(answer, ref);
        await requireReadPermission(reader);
        return prompt;
      },
      entry: (prompt) => ({
        entryType: "event_log",
        userId: reader.userId,
        eventType: "Read",
        entityType: "ai_gateway_raw_prompt",
        entityId: prompt.id <= MAX_LEDGER_ID ? prompt.id : null,
        // The name comes last: the ledger masks what looks like a key, up to the end of the line.
        description: `Read original prompt ${ref}, requested at ${new Date(prompt.requested_at).toISOString()}, ${describeEndpoint(prompt)}`,
      }),
    });
  } catch (error) {
    if (error instanceof RawPromptError || error instanceof ForbiddenException) throw error;
    // Every failure of the call and of the check is one of these, so this one is the ledger's.
    throw new RawPromptError("audit_ledger_unavailable", error);
  }
}
