import { safeFetch, UnsafeOutboundUrlError } from "../../utils/safeOutboundUrl";
import {
  GRAPH_BACKOFF_BASE_MS,
  GRAPH_BASE_URL,
  GRAPH_HOST,
  GRAPH_MAX_ATTEMPTS,
  GRAPH_MAX_PAGES,
  GRAPH_MAX_WAIT_MS,
  GRAPH_PAGE_SIZE,
  GRAPH_REQUEST_TIMEOUT_MS,
  PROMPT_PAGE_SIZE,
  REQUIRED_GRAPH_ROLES,
} from "./copilotUsage.constants";
import { MicrosoftAuthError, getAppToken } from "./microsoftAuth";
import { raceAbort } from "./microsoftLimit";

export type GraphErrorCode =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "throttled"
  | "unavailable"
  | "bad_response"
  | "foreign_link";

const MESSAGES: Record<GraphErrorCode, string> = {
  unauthorized: "Microsoft Graph did not accept the app's credentials",
  forbidden: "The app does not have the required Microsoft Graph permissions",
  not_found: "The requested Microsoft Graph item was not found",
  throttled: "Microsoft Graph is limiting requests; try again later",
  unavailable: "Microsoft Graph is unavailable",
  bad_response: "Microsoft Graph returned an unexpected response",
  foreign_link: "Microsoft Graph returned a link to another host",
};

/** Typed failure with a fixed message: never carries a token or response text. */
export class GraphError extends Error {
  readonly code: GraphErrorCode;
  readonly status?: number;
  constructor(code: GraphErrorCode, status?: number) {
    super(MESSAGES[code]);
    this.name = "GraphError";
    this.code = code;
    this.status = status;
  }
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
type SleepFn = (ms: number, signal?: AbortSignal) => Promise<void>;
type TokenFn = (orgId: number, tenantId: string, options?: { fresh?: boolean }) => Promise<string>;

/** Something a person typed into Copilot. Held in memory only: never log or store `text`. */
export interface CopilotPrompt {
  id: string;
  createdAt: string;
  /** Microsoft's name of the Copilot app, such as IPM.SkypeTeams.Message.Copilot.BizChat. */
  appClass: string;
  /** Microsoft's id of the conversation; null when it sent none. */
  sessionId: string | null;
  text: string;
}

export interface GraphPerson {
  name: string | null;
  email: string | null;
}

export interface GraphClient {
  /** Ids of the users in a group, nested groups included. Other member types are dropped. */
  getGroupMembers(groupId: string, signal?: AbortSignal): Promise<string[]>;
  /**
   * What a person typed into Copilot between two times, in no particular order. Replies,
   * attachments and everything else Microsoft sends along are dropped here.
   */
  getUserPrompts(
    userId: string,
    period: { from: Date; to: Date },
    signal?: AbortSignal,
  ): Promise<CopilotPrompt[]>;
  getPerson(userId: string, signal?: AbortSignal): Promise<GraphPerson>;
  /**
   * Proves the organization consented: all permissions are in a fresh token's roles.
   * Never reads a prompt.
   */
  checkAccess(signal?: AbortSignal): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function abortError(signal: AbortSignal): unknown {
  return signal.reason;
}

const defaultSleep: SleepFn = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal));
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(signal as AbortSignal));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });

/** True only for an https URL on exactly the Graph host, with no port or credentials. */
function isGraphUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.hostname === GRAPH_HOST &&
    url.port === "" &&
    url.username === "" &&
    url.password === ""
  );
}

/** The wait named by a 429's Retry-After header (seconds), capped; undefined without one. */
function retryAfterMs(response: Response): number | undefined {
  const header = response.headers.get("Retry-After")?.trim();
  return header && /^\d+$/.test(header)
    ? Math.min(Number(header) * 1000, GRAPH_MAX_WAIT_MS)
    : undefined;
}

function backoffMs(attempt: number): number {
  return Math.min(GRAPH_BACKOFF_BASE_MS * 2 ** attempt, GRAPH_MAX_WAIT_MS);
}

const textOrNull = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value : null;

/** The prompt in an interaction, or null for a reply or an item without a usable id or time. */
function toPrompt(item: Record<string, unknown> | null): CopilotPrompt | null {
  if (item?.interactionType !== "userPrompt") return null;
  const { id, createdDateTime, appClass, sessionId } = item;
  if (typeof id !== "string" || typeof createdDateTime !== "string") return null;
  if (Number.isNaN(Date.parse(createdDateTime))) return null;
  const content = (item.body as { content?: unknown } | null | undefined)?.content;
  return {
    id,
    createdAt: createdDateTime,
    appClass: typeof appClass === "string" ? appClass : "",
    sessionId: textOrNull(sessionId),
    text: typeof content === "string" ? content : "",
  };
}

function rolesOf(token: string): string[] {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());
    return Array.isArray(payload?.roles)
      ? payload.roles.filter((r: unknown) => typeof r === "string")
      : [];
  } catch {
    return [];
  }
}

/** A Graph client for the organization's tenant, signed in with the organization's credentials. */
export function createGraphClient(
  orgId: number,
  tenantId: string,
  deps: { fetch?: FetchFn; sleep?: SleepFn; getToken?: TokenFn } = {},
): GraphClient {
  if (!UUID.test(tenantId)) throw new MicrosoftAuthError("no_tenant");
  const doFetch = deps.fetch ?? safeFetch;
  const sleep = deps.sleep ?? defaultSleep;
  const getToken = deps.getToken ?? getAppToken;

  /** Marks a failure that is worth another attempt. */
  class Retry {
    constructor(
      readonly kind: "throttled" | "unavailable",
      readonly delayMs?: number,
    ) {}
  }

  /** Token call bounded by the attempt's signal; a transient failure is retried. */
  async function token(sig: AbortSignal, options?: { fresh?: boolean }): Promise<string> {
    try {
      return await raceAbort(
        Promise.resolve().then(() => getToken(orgId, tenantId, options)),
        sig,
      );
    } catch (error) {
      if (sig.aborted) throw error;
      if (error instanceof MicrosoftAuthError) {
        if (error.code === "unavailable") throw new Retry("unavailable");
        if (error.code === "consent_missing") throw new GraphError("forbidden");
        if (error.code === "not_configured") throw error;
      }
      throw new GraphError("unauthorized");
    }
  }

  /**
   * Runs `run` up to GRAPH_MAX_ATTEMPTS times in total. Each attempt has its own
   * timeout, combined with the caller's signal. `run` throws Retry for a failure
   * worth another attempt; a timeout counts as one. A caller abort stops at once.
   */
  async function withAttempts<T>(
    signal: AbortSignal | undefined,
    run: (sig: AbortSignal) => Promise<T>,
  ): Promise<T> {
    let last: "throttled" | "unavailable" = "unavailable";
    for (let attempt = 0; attempt < GRAPH_MAX_ATTEMPTS; attempt++) {
      if (signal?.aborted) throw abortError(signal);
      const timeout = AbortSignal.timeout(GRAPH_REQUEST_TIMEOUT_MS);
      const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;
      let delay = backoffMs(attempt);
      try {
        return await run(sig);
      } catch (error) {
        if (signal?.aborted) throw abortError(signal);
        if (error instanceof Retry) {
          last = error.kind;
          delay = error.delayMs ?? delay;
        } else if (timeout.aborted) {
          last = "unavailable";
        } else {
          throw error;
        }
      }
      if (attempt < GRAPH_MAX_ATTEMPTS - 1) {
        await sleep(delay, signal);
        if (signal?.aborted) throw abortError(signal);
      }
    }
    throw new GraphError(last);
  }

  async function getJson(url: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
    if (!isGraphUrl(url)) throw new GraphError("foreign_link");
    return withAttempts(signal, async (sig) => {
      const bearer = await token(sig);
      let response: Response;
      try {
        response = await doFetch(url, {
          method: "GET",
          headers: { Authorization: `Bearer ${bearer}`, Accept: "application/json" },
          signal: sig,
        });
      } catch (error) {
        if (error instanceof UnsafeOutboundUrlError) throw new GraphError("bad_response");
        throw new Retry("unavailable");
      }
      const { status } = response;
      if (response.ok) {
        let body: unknown;
        try {
          body = await response.json();
        } catch (error) {
          // A malformed body is Microsoft's fault; an abort or a dropped
          // connection is not, and is retried (or stops the call).
          if (error instanceof SyntaxError) throw new GraphError("bad_response", status);
          throw new Retry("unavailable");
        }
        if (body && typeof body === "object") return body as Record<string, unknown>;
        throw new GraphError("bad_response", status);
      }
      await response.body?.cancel().catch(() => undefined);
      if (status === 401) throw new GraphError("unauthorized", status);
      if (status === 403) throw new GraphError("forbidden", status);
      if (status === 404) throw new GraphError("not_found", status);
      if (status === 429) throw new Retry("throttled", retryAfterMs(response));
      if (status >= 500) throw new Retry("unavailable");
      throw new GraphError("bad_response", status);
    });
  }

  function uuid(raw: string): string {
    if (!UUID.test(raw)) throw new GraphError("not_found");
    return raw;
  }

  /** Every item of a list, following next links: Microsoft may send a short or empty page. */
  async function* items(
    first: string,
    signal?: AbortSignal,
  ): AsyncGenerator<Record<string, unknown> | null> {
    let url: string | null = first;
    for (let page = 0; url; page++) {
      if (page >= GRAPH_MAX_PAGES) throw new GraphError("bad_response");
      const body = await getJson(url, signal);
      if (!Array.isArray(body.value)) throw new GraphError("bad_response");
      yield* body.value as Array<Record<string, unknown> | null>;
      const next = body["@odata.nextLink"];
      url = typeof next === "string" ? next : null;
    }
  }

  return {
    async getGroupMembers(group, signal) {
      const ids = new Set<string>();
      const url = `${GRAPH_BASE_URL}/groups/${uuid(group)}/transitiveMembers?$select=id&$top=${GRAPH_PAGE_SIZE}`;
      for await (const member of items(url, signal)) {
        if (member?.["@odata.type"] === "#microsoft.graph.user" && typeof member.id === "string") {
          ids.add(member.id);
        }
      }
      return [...ids];
    },

    async getUserPrompts(userId, { from, to }, signal) {
      const prompts = new Map<string, CopilotPrompt>();
      const period = `createdDateTime gt ${from.toISOString()} and createdDateTime lt ${to.toISOString()}`;
      const url =
        `${GRAPH_BASE_URL}/copilot/users/${uuid(userId)}/interactionHistory/getAllEnterpriseInteractions` +
        `?$top=${PROMPT_PAGE_SIZE}&$filter=${encodeURIComponent(period)}`;
      for await (const item of items(url, signal)) {
        const prompt = toPrompt(item);
        if (prompt) prompts.set(prompt.id, prompt);
      }
      return [...prompts.values()];
    },

    async getPerson(userId, signal) {
      const person = await getJson(
        `${GRAPH_BASE_URL}/users/${uuid(userId)}?$select=displayName,mail,userPrincipalName`,
        signal,
      );
      return {
        name: textOrNull(person.displayName),
        email: textOrNull(person.mail) ?? textOrNull(person.userPrincipalName),
      };
    },

    async checkAccess(signal) {
      // A cached token keeps the roles from before consent for about an hour.
      const roles = rolesOf(await withAttempts(signal, (sig) => token(sig, { fresh: true })));
      if (!REQUIRED_GRAPH_ROLES.every((role) => roles.includes(role))) {
        throw new GraphError("forbidden");
      }
    },
  };
}
