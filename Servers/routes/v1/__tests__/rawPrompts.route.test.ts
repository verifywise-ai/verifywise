/**
 * /api/v1/ai-gateway/raw-prompts through the real permission middleware, translator,
 * controller, service and gateway client. Faked: the token check, the stored
 * permissions, the ledger's writes and the gateway itself (fetch).
 */
import { inspect } from "node:util";
import express from "express";
import request from "supertest";
import { BUILTIN_ROLE_PERMISSIONS } from "../../../config/rolePermissions.config";

const READ = "gatewayRawPrompts.read";
const mockUserHolds = jest.fn();

jest.mock("../../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: (req: any, res: any, next: any) => {
    if (!req.headers.authorization) return res.status(401).json({ message: "Unauthorized" });
    const { getTranslator } = jest.requireActual("../../../utils/i18n.utils");
    req.userId = 9;
    req.role = req.headers["x-role"] ?? "Investigators";
    req.isSuperAdmin = req.role === "SuperAdmin";
    req.organizationId = req.isSuperAdmin ? null : 42;
    req.t = getTranslator(req.headers["x-lang"] ?? "en");
    next();
  },
}));
jest.mock("../../../utils/rolePermissions.utils", () => ({
  requestHasPermission: async (req: any, key: string) =>
    (req.role === "Investigators" && key === "gatewayRawPrompts.read") ||
    (BUILTIN_ROLE_PERMISSIONS[req.role]?.has(key as never) ?? false),
  userHoldsPermissionNow: (...args: unknown[]) => mockUserHolds(...args),
}));

const mockLog = jest.fn();
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: mockLog, warn: mockLog, info: mockLog, debug: mockLog },
  logStructured: (...args: unknown[]) => mockLog(...args),
  logStructuredError: (...args: unknown[]) => mockLog(...args),
}));
const mockAppend = jest.fn();
const mockLedgerOn = jest.fn();
jest.mock("../../../utils/auditLedger.utils", () => ({
  appendToAuditLedger: (...args: unknown[]) => mockAppend(...args),
  isAuditLedgerEnabled: (...args: unknown[]) => mockLedgerOn(...args),
}));

import routes from "../rawPrompts.route";

const ROUTE = "/api/v1/ai-gateway/raw-prompts";
const app = express();
app.use(express.json());
app.use(ROUTE, routes);

const REF = "3f2b8c1e-5d4a-4b6f-9e7d-0a1b2c3d4e5f";
const TEXT = "the patient in bed 12 is called Rosalind";
const PROMPT = {
  id: 77,
  ref: REF,
  requested_at: "2026-12-24T09:15:00.123456+00:00",
  endpoint_id: 3,
  endpoint_name: "production",
  incomplete: false,
  guardrail_outcome: "allowed",
  messages: [{ role: "user", content: TEXT }],
  template_values: { note: TEXT },
};
const ROW = {
  id: 77,
  ref: REF,
  requested_at: "2026-12-24T09:15:00+00:00",
  source: "app",
  model: "gpt-4o",
  agent_run_id: null,
  guardrail_outcome: "allowed",
  incomplete: false,
  endpoint_id: 3,
  endpoint_name: "production",
  virtual_key_id: null,
  virtual_key_name: null,
  user_id: 5,
  user_name: "Ada",
};

const fetchMock = jest.fn();
const realFetch = global.fetch;
const gatewayAnswers = (body: unknown, status = 200) =>
  fetchMock.mockImplementation(
    async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
  );
const refusal = (status: number, code: string) =>
  gatewayAnswers({ detail: { code, message: `gateway: ${TEXT}` } }, status);

type Headers = Record<string, string>;
const signedIn = (headers: Headers = {}) => ({ authorization: "Bearer x", ...headers });
const read = (body?: object, ref = REF, headers: Headers = {}) =>
  request(app)
    .post(`${ROUTE}/${ref}/read`)
    .set(signedIn(headers))
    .send(body as object);
const list = (query = "", headers: Headers = {}) =>
  request(app).get(`${ROUTE}${query}`).set(signedIn(headers));

const consoles = (["log", "info", "warn", "error", "debug"] as const).map((name) =>
  jest.spyOn(console, name).mockImplementation(() => undefined),
);
/** Everything that was logged or written to the ledger. */
const traces = () =>
  inspect([mockLog.mock.calls, mockAppend.mock.calls, consoles.map((c) => c.mock.calls)], {
    depth: 12,
  });

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = fetchMock as never;
  mockUserHolds.mockResolvedValue(true);
  mockLedgerOn.mockResolvedValue(true);
  mockAppend.mockResolvedValue(true);
  gatewayAnswers(PROMPT);
});
afterEach(() => {
  // No log line, ledger entry or console output of any test holds the prompt.
  expect(traces()).not.toContain("Rosalind");
});
afterAll(() => {
  global.fetch = realFetch;
  consoles.forEach((c) => c.mockRestore());
});

describe.each([
  ["list", () => request(app).get(ROUTE)],
  ["read", () => request(app).post(`${ROUTE}/${REF}/read`)],
])("who may %s", (_name, ask) => {
  const as = (role: string) => ask().set({ authorization: "Bearer x", "x-role": role });
  beforeEach(() => gatewayAnswers({ ...PROMPT, rows: [], next_before_id: null }));

  it("answers 401 without a token", async () => {
    const res = await ask();
    expect(res.status).toBe(401);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["Admin", "Editor", "Reviewer", "Auditor", "SuperAdmin"])("refuses %s", async (role) => {
    const res = await as(role);
    expect(res.status).toBe(403);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it("answers a custom role with the permission", async () => {
    const res = await as("Investigators");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(mockUserHolds).toHaveBeenCalledWith(9, 42, READ);
  });

  it("refuses at once when the database no longer grants it, like authorize does", async () => {
    mockUserHolds.mockResolvedValue(false);
    const res = await as("Investigators");
    expect(res.status).toBe(403);
    expect(res.body).toEqual((await as("Admin")).body);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it("refuses when the permission cannot be checked", async () => {
    mockUserHolds.mockRejectedValue(new Error("SELECT secret_column FROM roles"));
    const res = await as("Investigators");
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("permission_check_failed");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(JSON.stringify(res.body) + traces()).not.toContain("secret_column");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks for the caller's organization, whatever the request says", async () => {
    const res = await ask()
      .query({ organization_id: 7, organizationId: 7 })
      .set(signedIn({ "x-organization-id": "7", "x-user-id": "1", "x-role": "Investigators" }));
    expect(res.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0];
    expect(init.headers).toMatchObject({ "x-organization-id": "42", "x-user-id": "9" });
    expect(url).not.toContain("rganization");
  });
});

describe("reading one prompt", () => {
  it("answers the prompt and records the reading first", async () => {
    let recordedBefore = false;
    mockAppend.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      recordedBefore = true;
      return true;
    });
    const res = await read({ logId: 5 });
    expect(recordedBefore).toBe(true);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "OK", data: PROMPT });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(new RegExp(`/internal/raw-prompts/${REF}/open$`));
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ log_id: 5 });
    expect(init.headers).not.toHaveProperty("x-verifywise-proxy");
    expect(mockAppend).toHaveBeenCalledTimes(1);
    expect(mockAppend).toHaveBeenCalledWith({
      organizationId: 42,
      entryType: "event_log",
      userId: 9,
      eventType: "Read",
      entityType: "ai_gateway_raw_prompt",
      entityId: 77,
      description: `Read original prompt ${REF}, requested at 2026-12-24T09:15:00.123Z, endpoint 3 production`,
    });
  });

  it("writes two entries for two readings", async () => {
    await read();
    await read();
    expect(mockAppend).toHaveBeenCalledTimes(2);
  });

  it("sends no log id when the request has none", async () => {
    expect((await read()).status).toBe(200);
    expect((await read({ logId: null })).status).toBe(200);
    for (const [, init] of fetchMock.mock.calls) expect(JSON.parse(init.body)).toEqual({});
  });

  it.each([
    [3, /, endpoint 3 since deleted$/],
    [null, /, endpoint since deleted$/],
  ])("names a deleted endpoint with id %p as such", async (endpoint_id, ending) => {
    gatewayAnswers({ ...PROMPT, endpoint_id, endpoint_name: null });
    expect((await read()).status).toBe(200);
    expect(mockAppend.mock.calls[0][0].description).toMatch(ending);
  });

  it("leaves out an id that the ledger's column cannot hold; the reference finds the row", async () => {
    gatewayAnswers({ ...PROMPT, id: 2 ** 31 });
    expect((await read()).status).toBe(200);
    expect(mockAppend.mock.calls[0][0]).toMatchObject({
      entityId: null,
      description: expect.stringContaining(REF),
    });
  });

  it("takes a reference in capitals as the same one", async () => {
    expect((await read(undefined, REF.toUpperCase())).status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toContain(`/${REF}/open`);
  });

  it("gives the gateway 60 seconds", async () => {
    const timeout = jest.spyOn(AbortSignal, "timeout");
    await read();
    expect(timeout).toHaveBeenCalledWith(60_000);
    timeout.mockRestore();
  });

  it("passes 10 MB on", async () => {
    const content = 'é"\\\n'.repeat(2_500_000);
    gatewayAnswers({ ...PROMPT, messages: [{ role: "user", content }] });
    const res = await read();
    expect(res.status).toBe(200);
    expect(res.body.data.messages[0].content === content).toBe(true);
  });

  it.each([
    "77",
    "..",
    "%2e%2e%2f%2e%2e",
    `..%2f${REF}`,
    `${REF}%2f..`,
    `${REF}%0a`,
    `{${REF}}`,
    REF.replace(/-/g, ""),
  ])("refuses the reference %s before any call", async (ref) => {
    const res = await read(undefined, ref);
    // ".." is resolved by the client itself, so no route matches it.
    expect([400, 404]).toContain(res.status);
    if (res.status === 400) expect(res.body.data.code).toBe("invalid_reference");
    expect(res.headers["cache-control"]).toBe(ref === ".." ? undefined : "no-store");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5, "5", true, [5], { a: 1 }, 2 ** 53])(
    "refuses the log id %p before any call",
    async (logId) => {
      const res = await read({ logId });
      expect(res.status).toBe(400);
      expect(res.body.data.code).toBe("invalid_log_id");
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("answers a log id that only the gateway refuses the same way", async () => {
    gatewayAnswers({ detail: [{ loc: ["body", "log_id"], input: 2 ** 40 }] }, 422);
    const res = await read({ logId: 2 ** 40 });
    expect(res.status).toBe(400);
    expect(res.body.data.code).toBe("invalid_log_id");
  });
});

describe("without an entry there is no prompt", () => {
  const withoutPrompt = (res: request.Response, status: number, code: string) => {
    expect(res.status).toBe(status);
    expect((res.body.data ?? res.body.error).code).toBe(code);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(JSON.stringify(res.body)).not.toContain("Rosalind");
  };

  it("does not ask the gateway while the ledger is off", async () => {
    mockLedgerOn.mockResolvedValue(false);
    withoutPrompt(await read(), 409, "audit_ledger_off");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it("refuses when the permission is taken away while the gateway answers", async () => {
    mockUserHolds.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const res = await read();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockUserHolds).toHaveBeenCalledTimes(2);
    expect(mockUserHolds.mock.invocationCallOrder[1]).toBeGreaterThan(
      fetchMock.mock.invocationCallOrder[0],
    );
    expect(mockUserHolds).toHaveBeenLastCalledWith(9, 42, READ);
    expect(res.status).toBe(403);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(JSON.stringify(res.body)).not.toContain("Rosalind");
    expect(res.body).toEqual((await read(undefined, REF, { "x-role": "Admin" })).body);
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it("refuses when the permission cannot be checked again after the gateway's answer", async () => {
    mockUserHolds.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error("connection lost"));
    withoutPrompt(await read(), 503, "permission_check_failed");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it("refuses when the ledger was switched off meanwhile", async () => {
    mockAppend.mockResolvedValue(false);
    withoutPrompt(await read(), 409, "audit_ledger_off");
  });

  it("refuses when the entry cannot be written", async () => {
    mockAppend.mockRejectedValue(new Error("INSERT INTO audit_ledger failed"));
    const res = await read();
    withoutPrompt(res, 503, "audit_ledger_unavailable");
    expect(JSON.stringify(res.body)).not.toContain("INSERT");
  });

  it.each([
    [404, "not_stored"],
    [404, "removed_by_retention"],
    [409, "store_off"],
    [409, "unreadable"],
  ])("passes on %i %s without an entry", async (status, code) => {
    refusal(status, code);
    withoutPrompt(await read(), status, code);
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it("translates by code, not by the gateway's text", async () => {
    refusal(404, "removed_by_retention");
    const message = async (lang: string) =>
      (await read(undefined, REF, { "x-lang": lang })).body.data.message;
    expect(await message("en")).toBe("This call is older than the originals that are still kept");
    expect(await message("de")).toMatch(/Originale/);
    expect(await message("fr")).toMatch(/originaux/);
  });

  it.each([
    ["another reference", { ...PROMPT, ref: "00000000-0000-4000-8000-000000000000" }],
    ["no reference", { ...PROMPT, ref: undefined }],
    ["no id", { ...PROMPT, id: undefined }],
    ["an id that is a text", { ...PROMPT, id: "77" }],
    ["no time", { ...PROMPT, requested_at: undefined }],
    ["a time that is none", { ...PROMPT, requested_at: "yesterday" }],
    ["no endpoint field", { ...PROMPT, endpoint_name: undefined }],
    ["no endpoint id field", { ...PROMPT, endpoint_id: undefined }],
    ["no messages", { ...PROMPT, messages: undefined }],
    ["nothing", null],
    ["text that is not JSON", `<html>${TEXT}</html>`],
  ])("refuses an answer with %s", async (_name, answer) => {
    gatewayAnswers(answer);
    withoutPrompt(await read(), 502, "ai_gateway_error");
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it.each([
    [401, "internal_key_rejected"],
    [403, "forbidden"],
    [404, "Not Found"],
    [500, TEXT],
    [503, "internal_key_not_configured"],
  ])("answers an unexpected %i of the gateway as 502", async (status, code) => {
    refusal(status, code);
    withoutPrompt(await read(), 502, "ai_gateway_error");
  });

  it("does not take a known code with another status for a refusal", async () => {
    refusal(500, "not_stored");
    withoutPrompt(await read(), 502, "ai_gateway_error");
  });

  it("answers 504 when the gateway takes too long", async () => {
    fetchMock.mockRejectedValue(new DOMException(TEXT, "TimeoutError"));
    withoutPrompt(await read(), 504, "ai_gateway_timeout");
  });

  it("answers 502 when the gateway cannot be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError(`fetch failed ${TEXT}`));
    const res = await read();
    withoutPrompt(res, 502, "ai_gateway_unavailable");
    expect(traces()).toContain("ai_gateway_unavailable");
  });
});

describe("the list", () => {
  beforeEach(() => gatewayAnswers({ rows: [ROW], next_before_id: 77 }));

  it("answers the rows and records nothing", async () => {
    const timeout = jest.spyOn(AbortSignal, "timeout");
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "OK", data: { rows: [ROW], next_before_id: 77 } });
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/internal\/raw-prompts$/);
    expect(timeout).toHaveBeenCalledWith(30_000);
    expect(mockAppend).not.toHaveBeenCalled();
    timeout.mockRestore();
  });

  it("works while the ledger is off", async () => {
    mockLedgerOn.mockResolvedValue(false);
    expect((await list()).status).toBe(200);
  });

  it("never passes on a field it does not know, such as a text", async () => {
    gatewayAnswers({
      rows: [{ ...ROW, messages: PROMPT.messages, content: TEXT }],
      next_before_id: null,
      endpoints: [{ id: 3, name: "support-faq", system_prompt: TEXT }],
      note: TEXT,
    });
    const res = await list();
    expect(res.body.data).toEqual({
      rows: [ROW],
      next_before_id: null,
      endpoints: [{ id: 3, name: "support-faq" }],
    });
  });

  it("passes the filters on and nothing else", async () => {
    await list(
      "?endpoint_id=3&outcome=blocked&from=2026-12-01&to=2026-12-02T10:00:00%2B01:00&before_id=9&limit=50&organization_id=7&x=%26outcome%3Dallowed",
    );
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      endpoint_id: "3",
      outcome: "blocked",
      from: "2026-12-01",
      to: "2026-12-02T10:00:00+01:00",
      before_id: "9",
      limit: "50",
    });
  });

  it("refuses a repeated filter before any call", async () => {
    const res = await list("?limit=5&limit=6");
    expect(res.status).toBe(400);
    expect(res.body.data.code).toBe("invalid_filter");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([400, 422])("answers a filter the gateway refuses (%i) with 400", async (status) => {
    gatewayAnswers({ detail: "from must be an ISO date" }, status);
    const res = await list("?from=yesterday");
    expect(res.status).toBe(400);
    expect(res.body.data.code).toBe("invalid_filter");
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("refuses an answer without rows", async () => {
    gatewayAnswers({ data: [] });
    const res = await list();
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("ai_gateway_error");
  });
});
