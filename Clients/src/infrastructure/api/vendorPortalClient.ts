/**
 * The vendor portal's network client.
 *
 * It is deliberately not `customAxios`: that instance adds the signed-in user's session token
 * to every request and ends the staff session on some refusals. A vendor contact has no staff
 * session, and a staff member who opens a portal link must not send theirs. This client sends
 * only what a call is given: the invitation token in a request body, or the portal session
 * token as `Authorization: Bearer`. It imports nothing from the Redux store.
 */
import { ENV_VARs } from "../../../env.vars";
import { getLanguage } from "../../i18n/domTranslator";

const BASE = `${ENV_VARs.URL}/api/v1/vendor-portal`;

/** A refusal from the portal API: its status, the machine-readable code, and the server's message. */
export class VendorPortalError extends Error {
  readonly status: number;
  readonly code: string | null;
  /** What else the server sent with the refusal (`problems`, `remaining`). */
  readonly detail: Record<string, unknown>;

  constructor(
    status: number,
    code: string | null,
    message: string,
    detail: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "VendorPortalError";
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

/** `status` 0 means the request never got an answer. */
function refusal(status: number, body: unknown): VendorPortalError {
  const envelope = asRecord(body);
  const data = asRecord(envelope.data);
  const message =
    (typeof data.message === "string" && data.message) ||
    (typeof envelope.data === "string" && envelope.data) ||
    (typeof envelope.message === "string" && envelope.message) ||
    "";
  return new VendorPortalError(
    status,
    typeof data.code === "string" ? data.code : null,
    message,
    data,
  );
}

interface CallOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  /** The portal session token. Absent on the invitation calls, which carry the link token in the body. */
  session?: string;
  json?: unknown;
  form?: FormData;
}

async function send(path: string, options: CallOptions): Promise<Response> {
  const headers: Record<string, string> = { "Accept-Language": getLanguage() };
  if (options.session) headers.Authorization = `Bearer ${options.session}`;
  if (options.json !== undefined) headers["Content-Type"] = "application/json";
  try {
    return await fetch(`${BASE}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.form ?? (options.json !== undefined ? JSON.stringify(options.json) : undefined),
      // No cookies: the portal has none of its own, and the staff refresh cookie is not its business.
      credentials: "omit",
      cache: "no-store",
    });
  } catch {
    throw new VendorPortalError(0, null, "");
  }
}

/** The JSON of an answer; null when it has none, as an error page of a proxy. */
const readBody = (response: Response): Promise<unknown> => response.json().catch(() => null);

/** Calls the portal API and returns the `data` of its answer. Throws VendorPortalError otherwise. */
export async function portalCall<T>(path: string, options: CallOptions = {}): Promise<T> {
  const response = await send(path, options);
  const body = await readBody(response);
  if (!response.ok) throw refusal(response.status, body);
  return asRecord(body).data as T;
}

/** Fetches a file of the assessment. Throws VendorPortalError when it is refused. */
export async function portalDownload(path: string, session: string): Promise<Blob> {
  const response = await send(path, { session });
  if (!response.ok) {
    const body = await readBody(response);
    throw refusal(response.status, body);
  }
  return response.blob();
}
