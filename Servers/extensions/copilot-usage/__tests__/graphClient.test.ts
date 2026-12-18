const mockSafeFetch = jest.fn();
jest.mock("../../../utils/safeOutboundUrl", () => {
  class UnsafeOutboundUrlError extends Error {}
  return { safeFetch: (...a: unknown[]) => mockSafeFetch(...a), UnsafeOutboundUrlError };
});
jest.mock("../microsoftAuth", () => {
  class MicrosoftAuthError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
  return { MicrosoftAuthError, getAppToken: jest.fn() };
});

import { GraphError, createGraphClient } from "../graphClient";
import { MicrosoftAuthError } from "../microsoftAuth";

const ORG = 7;
const TENANT = "11111111-2222-3333-4444-555555555555";
const GROUP = "22222222-2222-3333-4444-555555555555";
const TOKEN = "bearer-secret-token";
const BASE = "https://graph.microsoft.com/v1.0";

const json = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (k: string) => headers[k] ?? headers[k.toLowerCase()] ?? null },
  json: async () => body,
  body: { cancel: async () => undefined },
});
const user = (id: string) => ({ "@odata.type": "#microsoft.graph.user", id });

function make(extra: { sleep?: jest.Mock; getToken?: jest.Mock } = {}) {
  const sleep = extra.sleep ?? jest.fn(async () => undefined);
  const getToken = extra.getToken ?? jest.fn(async () => TOKEN);
  return {
    sleep,
    getToken,
    client: createGraphClient(ORG, TENANT, {
      fetch: mockSafeFetch as never,
      sleep,
      getToken,
    }),
  };
}
const failure = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as GraphError;
  }
  throw new Error("expected a rejection");
};
const urls = () => mockSafeFetch.mock.calls.map((c) => String(c[0]));

function tokenWithRoles(roles: string[]): string {
  return `h.${Buffer.from(JSON.stringify({ roles })).toString("base64url")}.s`;
}
const ALL_ROLES = [
  "AiEnterpriseInteraction.Read.All",
  "GroupMember.ReadBasic.All",
  "User.ReadBasic.All",
];

beforeEach(() => mockSafeFetch.mockReset());

describe("getGroupMembers", () => {
  it("reads transitive members with the bearer token and keeps only users", async () => {
    mockSafeFetch.mockResolvedValueOnce(
      json(200, {
        value: [user("u1"), { "@odata.type": "#microsoft.graph.group", id: "g1" }, user("u2")],
      }),
    );
    const { client, getToken } = make();
    await expect(client.getGroupMembers(GROUP)).resolves.toEqual(["u1", "u2"]);
    expect(urls()[0]).toMatch(`${BASE}/groups/${GROUP}/transitiveMembers`);
    expect(mockSafeFetch.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(getToken).toHaveBeenCalledWith(ORG, TENANT, undefined);
  });

  it("follows @odata.nextLink and de-duplicates", async () => {
    const next = `${BASE}/groups/${GROUP}/transitiveMembers?$skiptoken=abc`;
    mockSafeFetch
      .mockResolvedValueOnce(json(200, { value: [user("u1")], "@odata.nextLink": next }))
      .mockResolvedValueOnce(json(200, { value: [user("u1"), user("u2")] }));
    const { client } = make();
    await expect(client.getGroupMembers(GROUP)).resolves.toEqual(["u1", "u2"]);
    expect(urls()[1]).toBe(next);
  });

  it.each([
    "https://evil.test/x",
    "https://graph.microsoft.com.evil.test/v1.0/x",
    "http://graph.microsoft.com/v1.0/x",
    "https://graph.microsoft.com:8443/v1.0/x",
    "https://user:pw@graph.microsoft.com/v1.0/x",
    "not a url",
  ])("never fetches or sends the token to next link %s", async (link) => {
    mockSafeFetch.mockResolvedValueOnce(json(200, { value: [], "@odata.nextLink": link }));
    const { client, getToken } = make();
    const err = await failure(client.getGroupMembers(GROUP));
    expect(err.code).toBe("foreign_link");
    expect(mockSafeFetch).toHaveBeenCalledTimes(1);
    expect(getToken).toHaveBeenCalledTimes(1);
  });

  it("stops a next-link loop as bad_response", async () => {
    mockSafeFetch.mockImplementation(async () =>
      json(200, { value: [], "@odata.nextLink": `${BASE}/groups/${GROUP}/transitiveMembers?p=1` }),
    );
    const { client } = make();
    expect((await failure(client.getGroupMembers(GROUP))).code).toBe("bad_response");
  });

  it("refuses a group id that is not a UUID before any request", async () => {
    const { client } = make();
    expect((await failure(client.getGroupMembers("../me"))).code).toBe("not_found");
    expect(mockSafeFetch).not.toHaveBeenCalled();
  });

  it("refuses a tenant that is not a UUID", () => {
    expect(() => createGraphClient(ORG, "x/y")).toThrow(MicrosoftAuthError);
  });

  it.each([
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [400, "bad_response"],
  ])("maps %i to %s without retrying", async (status, code) => {
    mockSafeFetch.mockResolvedValueOnce(json(status));
    const { client } = make();
    const err = await failure(client.getGroupMembers(GROUP));
    expect(err.code).toBe(code);
    expect(err.status).toBe(status);
    expect(mockSafeFetch).toHaveBeenCalledTimes(1);
    expect(err.message).not.toContain(TOKEN);
  });

  it("maps a body that is not JSON or lacks value to bad_response", async () => {
    mockSafeFetch.mockResolvedValueOnce({
      ...json(200),
      json: async () => {
        throw new SyntaxError("bad");
      },
    });
    const { client } = make();
    expect((await failure(client.getGroupMembers(GROUP))).code).toBe("bad_response");
    mockSafeFetch.mockResolvedValueOnce(json(200, { nope: 1 }));
    expect((await failure(client.getGroupMembers(GROUP))).code).toBe("bad_response");
  });
});

describe("retries", () => {
  it("honours Retry-After, capped at 60 seconds", async () => {
    mockSafeFetch
      .mockResolvedValueOnce(json(429, {}, { "Retry-After": "7" }))
      .mockResolvedValueOnce(json(429, {}, { "Retry-After": "9999" }))
      .mockResolvedValueOnce(json(200, { value: [user("u1")] }));
    const { client, sleep } = make();
    await expect(client.getGroupMembers(GROUP)).resolves.toEqual(["u1"]);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([7000, 60000]);
  });

  it("backs off exponentially without Retry-After", async () => {
    mockSafeFetch
      .mockResolvedValueOnce(json(429))
      .mockResolvedValueOnce(json(503))
      .mockResolvedValueOnce(json(429))
      .mockResolvedValueOnce(json(200, { value: [] }));
    const { client, sleep } = make();
    await client.getGroupMembers(GROUP);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([500, 1000, 2000]);
  });

  it("gives up after 5 requests in total as throttled for 429", async () => {
    mockSafeFetch.mockResolvedValue(json(429));
    const { client } = make();
    const err = await failure(client.getGroupMembers(GROUP));
    expect(err.code).toBe("throttled");
    expect(mockSafeFetch).toHaveBeenCalledTimes(5);
  });

  it("ends as unavailable for repeated 5xx", async () => {
    mockSafeFetch.mockResolvedValue(json(502));
    const { client } = make();
    expect((await failure(client.getGroupMembers(GROUP))).code).toBe("unavailable");
    expect(mockSafeFetch).toHaveBeenCalledTimes(5);
  });

  it("retries network failures and ends as unavailable", async () => {
    mockSafeFetch.mockRejectedValue(new TypeError("fetch failed"));
    const { client } = make();
    const err = await failure(client.getGroupMembers(GROUP));
    expect(err.code).toBe("unavailable");
    expect(mockSafeFetch).toHaveBeenCalledTimes(5);
    expect((err as { cause?: unknown }).cause).toBeUndefined();
  });

  it("gives every request a timeout signal", async () => {
    mockSafeFetch.mockResolvedValueOnce(json(200, { value: [] }));
    const { client } = make();
    await client.getGroupMembers(GROUP);
    expect(mockSafeFetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it("stops at once when the caller's signal is already aborted", async () => {
    const ctl = new AbortController();
    ctl.abort();
    const { client } = make();
    const err = await failure(client.getGroupMembers(GROUP, ctl.signal));
    expect(err.name).toBe("AbortError");
    expect(mockSafeFetch).not.toHaveBeenCalled();
  });

  it("stops during a backoff sleep without a further request", async () => {
    const ctl = new AbortController();
    mockSafeFetch.mockResolvedValue(json(429));
    const sleep = jest.fn(async () => {
      ctl.abort();
    });
    const { client } = make({ sleep });
    const err = await failure(client.getGroupMembers(GROUP, ctl.signal));
    expect(err.name).toBe("AbortError");
    expect(mockSafeFetch).toHaveBeenCalledTimes(1);
  });

  it("does not retry when the caller aborts a request in flight", async () => {
    const ctl = new AbortController();
    mockSafeFetch.mockImplementation(async () => {
      ctl.abort();
      throw new DOMException("Aborted", "AbortError");
    });
    const { client } = make();
    const err = await failure(client.getGroupMembers(GROUP, ctl.signal));
    expect(err.name).toBe("AbortError");
    expect(mockSafeFetch).toHaveBeenCalledTimes(1);
  });

  describe("with both a caller's signal and the request timeout", () => {
    let timeouts: AbortController[];
    let spy: jest.SpyInstance;
    beforeEach(() => {
      timeouts = [];
      spy = jest.spyOn(AbortSignal, "timeout").mockImplementation(() => {
        timeouts.push(new AbortController());
        return timeouts[timeouts.length - 1].signal;
      });
      // Answers only by failing when its signal aborts, as fetch does.
      mockSafeFetch.mockImplementation(
        (_url: string, { signal }: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason)),
          ),
      );
    });
    afterEach(() => spy.mockRestore());
    const sent = async (count: number) => {
      while (mockSafeFetch.mock.calls.length < count) await new Promise((r) => setImmediate(r));
    };

    it("ends the request for good when the caller aborts", async () => {
      const ctl = new AbortController();
      const { client } = make();
      const pending = failure(client.getGroupMembers(GROUP, ctl.signal));
      await sent(1);
      ctl.abort();
      expect((await pending).name).toBe("AbortError");
      expect(mockSafeFetch).toHaveBeenCalledTimes(1);
      expect(timeouts[0].signal.aborted).toBe(false);
    });

    it("sends the request again when only the timeout passed", async () => {
      const ctl = new AbortController();
      const { client } = make();
      const pending = client.getGroupMembers(GROUP, ctl.signal);
      await sent(1);
      mockSafeFetch.mockResolvedValueOnce(json(200, { value: [user("u1")] }));
      timeouts[0].abort(new DOMException("Timed out", "TimeoutError"));
      await expect(pending).resolves.toEqual(["u1"]);
      expect(mockSafeFetch).toHaveBeenCalledTimes(2);
    });
  });

  it("turns a token failure into an unauthorized error with a fixed message", async () => {
    const getToken = jest.fn(async () => {
      throw new MicrosoftAuthError("exchange_failed" as never);
    });
    const { client } = make({ getToken });
    const err = await failure(client.getGroupMembers(GROUP));
    expect(err.code).toBe("unauthorized");
    expect(mockSafeFetch).not.toHaveBeenCalled();
  });
});

describe("failures while reading a 200 body", () => {
  const brokenBody = (error: unknown) => ({
    ...json(200),
    json: async () => {
      throw error;
    },
  });

  it("reports a caller abort as an abort, not bad_response", async () => {
    const ctl = new AbortController();
    mockSafeFetch.mockResolvedValue({
      ...json(200),
      json: async () => {
        ctl.abort();
        throw new DOMException("Aborted", "AbortError");
      },
    });
    const { client } = make();
    const err = await failure(client.getGroupMembers(GROUP, ctl.signal));
    expect(err.name).toBe("AbortError");
    expect(mockSafeFetch).toHaveBeenCalledTimes(1);
  });

  it("retries a dropped connection and ends as unavailable", async () => {
    mockSafeFetch.mockResolvedValue(brokenBody(new TypeError("terminated")));
    const { client } = make();
    expect((await failure(client.getGroupMembers(GROUP))).code).toBe("unavailable");
    expect(mockSafeFetch).toHaveBeenCalledTimes(5);
  });

  it("recovers when a later attempt reads the body", async () => {
    mockSafeFetch
      .mockResolvedValueOnce(brokenBody(new TypeError("terminated")))
      .mockResolvedValueOnce(json(200, { value: [user("u1")] }));
    const { client } = make();
    await expect(client.getGroupMembers(GROUP)).resolves.toEqual(["u1"]);
  });

  it("retries a request timeout during the body", async () => {
    const timeoutCtl = new AbortController();
    const spy = jest.spyOn(AbortSignal, "timeout").mockReturnValue(timeoutCtl.signal);
    try {
      mockSafeFetch.mockResolvedValue({
        ...json(200),
        json: async () => {
          timeoutCtl.abort(new DOMException("Timed out", "TimeoutError"));
          throw new DOMException("Timed out", "TimeoutError");
        },
      });
      const { client } = make();
      expect((await failure(client.getGroupMembers(GROUP))).code).toBe("unavailable");
      expect(mockSafeFetch).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("token failures", () => {
  const authError = (code: string) => new MicrosoftAuthError(code as never);
  const rejecting = (code: string) => jest.fn(async () => Promise.reject(authError(code)));

  it("retries an unavailable token up to 5 times in total, then ends as unavailable", async () => {
    const getToken = rejecting("unavailable");
    const { client, sleep } = make({ getToken });
    expect((await failure(client.getGroupMembers(GROUP))).code).toBe("unavailable");
    expect(getToken).toHaveBeenCalledTimes(5);
    expect(sleep).toHaveBeenCalledTimes(4);
    expect(mockSafeFetch).not.toHaveBeenCalled();
  });

  it("counts a token failure as an attempt of the request", async () => {
    const getToken = jest
      .fn()
      .mockRejectedValueOnce(authError("unavailable"))
      .mockResolvedValue(TOKEN);
    mockSafeFetch.mockResolvedValue(json(503));
    const { client } = make({ getToken });
    await failure(client.getGroupMembers(GROUP));
    expect(getToken).toHaveBeenCalledTimes(5);
    expect(mockSafeFetch).toHaveBeenCalledTimes(4);
  });

  it("maps consent_missing to forbidden without retrying", async () => {
    const getToken = rejecting("consent_missing");
    const { client } = make({ getToken });
    expect((await failure(client.getGroupMembers(GROUP))).code).toBe("forbidden");
    expect(getToken).toHaveBeenCalledTimes(1);
  });

  it("rethrows not_configured unchanged", async () => {
    const getToken = rejecting("not_configured");
    const { client } = make({ getToken });
    const err = (await failure(client.getGroupMembers(GROUP))) as unknown as MicrosoftAuthError;
    expect(err).toBeInstanceOf(MicrosoftAuthError);
    expect(err.code).toBe("not_configured");
    expect(getToken).toHaveBeenCalledTimes(1);
  });

  it.each(["exchange_failed", "no_tenant"])("keeps %s as unauthorized without retry", async (c) => {
    const getToken = rejecting(c);
    const { client } = make({ getToken });
    expect((await failure(client.getGroupMembers(GROUP))).code).toBe("unauthorized");
    expect(getToken).toHaveBeenCalledTimes(1);
  });

  it("stops a hanging token call when the caller aborts", async () => {
    const ctl = new AbortController();
    const getToken = jest.fn(() => new Promise<string>(() => undefined));
    const { client } = make({ getToken });
    const pending = failure(client.getGroupMembers(GROUP, ctl.signal));
    ctl.abort();
    expect((await pending).name).toBe("AbortError");
  });

  it("treats a hanging token call as a timeout and retries", async () => {
    const spy = jest.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const c = new AbortController();
      queueMicrotask(() => c.abort(new DOMException("Timed out", "TimeoutError")));
      return c.signal;
    });
    try {
      const getToken = jest.fn(() => new Promise<string>(() => undefined));
      const { client } = make({ getToken });
      expect((await failure(client.getGroupMembers(GROUP))).code).toBe("unavailable");
      expect(getToken).toHaveBeenCalledTimes(5);
    } finally {
      spy.mockRestore();
    }
  });

  it("does not leave an unhandled rejection when the token call loses the race", async () => {
    const unhandled = jest.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const ctl = new AbortController();
      let rejectToken: (e: unknown) => void = () => undefined;
      const getToken = jest.fn(() => new Promise<string>((_, rej) => (rejectToken = rej)));
      const { client } = make({ getToken });
      const pending = failure(client.getGroupMembers(GROUP, ctl.signal));
      ctl.abort();
      await pending;
      rejectToken(new Error("late"));
      await new Promise((r) => setImmediate(r));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("applies the same retries to checkAccess's fresh token", async () => {
    const getToken = jest
      .fn()
      .mockRejectedValueOnce(authError("unavailable"))
      .mockRejectedValueOnce(authError("unavailable"))
      .mockResolvedValue(tokenWithRoles(ALL_ROLES));
    const { client } = make({ getToken });
    await expect(client.checkAccess()).resolves.toBeUndefined();
    expect(getToken).toHaveBeenCalledTimes(3);
    expect(getToken).toHaveBeenLastCalledWith(ORG, TENANT, { fresh: true });
  });

  it("ends checkAccess as unavailable after 5 token failures", async () => {
    const getToken = rejecting("unavailable");
    const { client } = make({ getToken });
    expect((await failure(client.checkAccess())).code).toBe("unavailable");
    expect(getToken).toHaveBeenCalledTimes(5);
  });
});

describe("checkAccess", () => {
  it("reads roles from a fresh token and passes with all three", async () => {
    const getToken = jest.fn(async () => tokenWithRoles(ALL_ROLES));
    const { client } = make({ getToken });
    await expect(client.checkAccess()).resolves.toBeUndefined();
    expect(getToken).toHaveBeenCalledWith(ORG, TENANT, { fresh: true });
    expect(mockSafeFetch).not.toHaveBeenCalled();
  });

  it.each(ALL_ROLES)("is forbidden without %s", async (missing) => {
    const getToken = jest.fn(async () => tokenWithRoles(ALL_ROLES.filter((r) => r !== missing)));
    const { client } = make({ getToken });
    expect((await failure(client.checkAccess())).code).toBe("forbidden");
  });

  it("is forbidden for a token without roles or one that is not a JWT", async () => {
    for (const t of ["opaque", "a.b.c", "h.e30.s"]) {
      const { client } = make({ getToken: jest.fn(async () => t) });
      expect((await failure(client.checkAccess())).code).toBe("forbidden");
    }
  });

  it("stops a hanging token call when the caller aborts", async () => {
    const ctl = new AbortController();
    const getToken = jest.fn(() => new Promise<string>(() => undefined));
    const { client } = make({ getToken });
    const pending = failure(client.checkAccess(ctl.signal));
    ctl.abort();
    expect((await pending).name).toBe("AbortError");
    expect(getToken).toHaveBeenCalledTimes(1);
  });

  it("stops during a backoff wait when the caller aborts", async () => {
    const ctl = new AbortController();
    const getToken = jest.fn(async () => {
      throw new MicrosoftAuthError("unavailable" as never);
    });
    const sleep = jest.fn(async () => ctl.abort());
    const { client } = make({ getToken, sleep });
    expect((await failure(client.checkAccess(ctl.signal))).name).toBe("AbortError");
    expect(sleep).toHaveBeenCalledWith(500, ctl.signal);
    expect(getToken).toHaveBeenCalledTimes(1);
  });

  it("never puts a token in an error", async () => {
    const t = tokenWithRoles([]);
    const { client } = make({ getToken: jest.fn(async () => t) });
    const err = await failure(client.checkAccess());
    expect(err.message).not.toContain(t);
    expect(JSON.stringify(err)).not.toContain(t);
  });
});

describe("getUserPrompts", () => {
  const PERSON = "cccccccc-3333-4333-8333-333333333333";
  const period = { from: new Date("2026-12-06T00:00:00Z"), to: new Date("2026-12-13T00:00:00Z") };
  const item = (id: string, changes = {}) => ({
    id,
    interactionType: "userPrompt",
    createdDateTime: "2026-12-12T10:00:00Z",
    appClass: "IPM.SkypeTeams.Message.Copilot.Word",
    sessionId: "19:session",
    body: { contentType: "text", content: `text ${id}` },
    attachments: [{ content: "dropped" }],
    ...changes,
  });

  it("asks for the period, follows an empty last page and keeps only prompts", async () => {
    const next = `${BASE}/copilot/users/${PERSON}/interactionHistory/getAllEnterpriseInteractions?$skiptoken=a`;
    mockSafeFetch
      .mockResolvedValueOnce(
        json(200, {
          value: [
            item("a"),
            item("a"),
            item("reply", { interactionType: "aiResponse" }),
            item("no-time", { createdDateTime: "soon" }),
            item("no-body", { body: null }),
            null,
          ],
          "@odata.nextLink": next,
        }),
      )
      .mockResolvedValueOnce(json(200, { value: [] }));
    const { client } = make();
    const common = {
      createdAt: "2026-12-12T10:00:00Z",
      appClass: "IPM.SkypeTeams.Message.Copilot.Word",
      sessionId: "19:session",
    };
    await expect(client.getUserPrompts(PERSON, period)).resolves.toEqual([
      { id: "a", text: "text a", ...common },
      { id: "no-body", text: "", ...common },
    ]);
    const first = new URL(urls()[0]);
    expect(first.pathname).toBe(
      `/v1.0/copilot/users/${PERSON}/interactionHistory/getAllEnterpriseInteractions`,
    );
    expect(first.searchParams.get("$filter")).toBe(
      "createdDateTime gt 2026-12-06T00:00:00.000Z and createdDateTime lt 2026-12-13T00:00:00.000Z",
    );
    expect(urls()[1]).toBe(next);
  });

  it.each([undefined, null, 7, {}, " "])("has no session for %j", async (sessionId) => {
    mockSafeFetch.mockResolvedValueOnce(json(200, { value: [item("a", { sessionId })] }));
    const [prompt] = await make().client.getUserPrompts(PERSON, period);
    expect(prompt.sessionId).toBeNull();
  });

  it("refuses a person id that is not a UUID and a next link to another host", async () => {
    const { client } = make();
    expect((await failure(client.getUserPrompts("../me", period))).code).toBe("not_found");
    expect((await failure(client.getPerson("../me"))).code).toBe("not_found");
    expect(mockSafeFetch).not.toHaveBeenCalled();
    mockSafeFetch.mockResolvedValueOnce(
      json(200, { value: [], "@odata.nextLink": "https://evil.test/x" }),
    );
    expect((await failure(client.getUserPrompts(PERSON, period))).code).toBe("foreign_link");
  });

  it("reads a person's name, and the sign-in name when there is no mail", async () => {
    mockSafeFetch.mockResolvedValueOnce(
      json(200, { displayName: "Olivia Bennett", mail: null, userPrincipalName: "olivia@x.test" }),
    );
    await expect(make().client.getPerson(PERSON)).resolves.toEqual({
      name: "Olivia Bennett",
      email: "olivia@x.test",
    });
  });
});
