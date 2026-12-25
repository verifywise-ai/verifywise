/**
 * Server-to-server calls to the AI Gateway's internal API.
 *
 * Same trust model as the proxy in routes/aiGateway.route.ts: the internal key
 * authenticates the backend, and the gateway trusts the organization and role
 * headers. Callers must pass the signed-in user's own organization and role
 * from the request, never values supplied by the client.
 */

import { getGatewayInternalKey, getGatewayUrl } from "./aiGatewayConfig";

const AI_GATEWAY_TIMEOUT_MS = 10_000;

/** Upstream bodies are cut to this length in error messages, so logs stay readable. */
const ERROR_BODY_MAX_CHARS = 200;

export interface AiGatewayRequestOptions {
  organizationId?: number;
  role?: string;
  userId?: number;
  body?: object;
  /** Overrides the default timeout, for long-running calls such as the retention purge. */
  timeoutMs?: number;
  /** Forwarded as x-request-id so logs thread across services. */
  requestId?: string;
  /**
   * For an answer that can hold a person's prompt: no error quotes any of it. An
   * AiGatewayError then has the status and, as its body, at most `{ detail: { code } }`.
   */
  confidential?: boolean;
}

/** A non-2xx response from the gateway; carries its status and parsed body. */
export class AiGatewayError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: unknown,
    message: string,
  ) {
    super(message);
    this.name = "AiGatewayError";
  }
}

/** The code of a gateway refusal (`{ detail: { code } }`), when it is a plain word. */
function refusalCode(text: string): string | undefined {
  try {
    const code = JSON.parse(text)?.detail?.code;
    return typeof code === "string" && /^[a-z_]{1,64}$/.test(code) ? code : undefined;
  } catch {
    return undefined;
  }
}

/** The parsed answer of a confidential call; its errors hold no part of the text. */
async function readConfidential(response: Response, path: string): Promise<any> {
  const text = await response.text();
  if (!response.ok) {
    const code = refusalCode(text);
    throw new AiGatewayError(
      response.status,
      code && { detail: { code } },
      `AIGateway ${path} returned ${response.status}`,
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    // Not passed on: the parser's message quotes the text.
    throw new AiGatewayError(
      response.status,
      undefined,
      `AIGateway ${path} returned ${response.status} without valid JSON`,
    );
  }
}

/**
 * Call an AI Gateway internal endpoint; throws an AiGatewayError on a non-2xx
 * response, or the fetch error on a timeout or network failure.
 */
export async function aiGatewayRequest(
  method: string,
  path: string,
  options: AiGatewayRequestOptions = {},
): Promise<any> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-internal-key": getGatewayInternalKey(),
  };
  if (options.organizationId !== undefined) {
    headers["x-organization-id"] = String(options.organizationId);
  }
  if (options.role) headers["x-role"] = options.role;
  if (options.userId !== undefined) headers["x-user-id"] = String(options.userId);
  if (options.requestId) headers["x-request-id"] = options.requestId;

  const response = await fetch(`${getGatewayUrl()}${path}`, {
    method,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(options.timeoutMs ?? AI_GATEWAY_TIMEOUT_MS),
  });
  if (options.confidential) return readConfidential(response, path);
  if (!response.ok) {
    const text = await response.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Not JSON: keep the raw text.
    }
    const excerpt =
      text.length > ERROR_BODY_MAX_CHARS ? `${text.slice(0, ERROR_BODY_MAX_CHARS)}...` : text;
    throw new AiGatewayError(
      response.status,
      body,
      `AIGateway ${path} returned ${response.status}: ${excerpt}`,
    );
  }
  return response.json();
}
