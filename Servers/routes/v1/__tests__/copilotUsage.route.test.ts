/**
 * /api/v1/copilot-usage through the real gate, role matrix, translator and controller.
 * Only the token check and the services are faked.
 */
import request from "supertest";
import express from "express";
import { BUILTIN_ROLE_PERMISSIONS } from "../../../config/rolePermissions.config";

jest.mock("../../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: (req: any, res: any, next: any) => {
    if (!req.headers.authorization) return res.status(401).json({ message: "Unauthorized" });
    const { getTranslator } = jest.requireActual("../../../utils/i18n.utils");
    req.userId = 9;
    req.organizationId = Number(req.headers["x-org"] ?? 42);
    req.role = req.headers["x-role"] ?? "Admin";
    req.t = getTranslator(req.headers["x-lang"] ?? "en");
    next();
  },
}));
jest.mock("../../../utils/rolePermissions.utils", () => {
  // Besides the built-in roles, a custom role named after the only permission it holds.
  const roleHasPermission = async (_org: number | null, role: string, key: string) =>
    role === key || (BUILTIN_ROLE_PERMISSIONS[role]?.has(key as never) ?? false);
  return {
    roleHasPermission,
    requestHasPermission: async (req: any, key: string) =>
      roleHasPermission(req.organizationId ?? null, req.role, key),
  };
});
jest.mock("../../../domain.layer/models/extension/extension.model", () => ({
  ExtensionModel: { findByKey: jest.fn(async () => ({ id: 90 })) },
}));
const mockEnablement = jest.fn();
jest.mock("../../../domain.layer/models/extension/extensionEnablement.model", () => ({
  ExtensionEnablementModel: { findByExtensionId: (...a: unknown[]) => mockEnablement(...a) },
}));

const mockFileLog = jest.fn();
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: mockFileLog, warn: mockFileLog, info: mockFileLog, debug: mockFileLog },
  logStructured: (...args: unknown[]) => mockFileLog(...args),
  logStructuredError: (...args: unknown[]) => mockFileLog(...args),
}));
const mockEvent = jest.fn();
jest.mock("../../../utils/logger/dbLogger", () => ({
  logEvent: (...args: unknown[]) => mockEvent(...args),
}));
const mockLedger = jest.fn();
jest.mock("../../../utils/auditLedger.utils", () => ({
  appendToAuditLedger: (...args: unknown[]) => mockLedger(...args),
}));

jest.mock("../../../extensions/copilot-usage/connection.service", () => ({
  getConnection: jest.fn(),
  confirmNotice: jest.fn(),
  startSignIn: jest.fn(),
  completeSignIn: jest.fn(),
  completeConsent: jest.fn(),
  checkConnection: jest.fn(),
  disconnect: jest.fn(),
}));
// Only the three calls the routes make; envValue and the rest stay real (the gate reads them).
jest.mock("../../../extensions/copilot-usage/credentials.service", () => ({
  ...jest.requireActual("../../../extensions/copilot-usage/credentials.service"),
  getAppRegistration: jest.fn(),
  saveAppRegistration: jest.fn(),
  removeAppRegistration: jest.fn(),
}));
jest.mock("../../../extensions/copilot-usage/teams.service", () => ({
  saveTeams: jest.fn(),
  checkTeam: jest.fn(),
}));
jest.mock("../../../extensions/copilot-usage/settings.service", () => ({
  getOverview: jest.fn(),
  saveSettings: jest.fn(),
}));
jest.mock("../../../extensions/copilot-usage/stats.service", () => ({ getCoverage: jest.fn() }));
jest.mock("../../../extensions/copilot-usage/findingsList.service", () => ({
  listFindings: jest.fn(),
  getFindingDetails: jest.fn(),
}));
jest.mock("../../../extensions/copilot-usage/findings.service", () => ({
  dismissFinding: jest.fn(),
}));

jest.mock("../../../extensions/copilot-usage/prompts.service", () => ({
  previewPrompts: jest.fn(),
}));
jest.mock("../../../extensions/copilot-usage/purposes.service", () => ({
  getPurposesOverview: jest.fn(),
  createPurpose: jest.fn(),
  updatePurpose: jest.fn(),
  deletePurpose: jest.fn(),
  addStarterPurposes: jest.fn(),
}));
jest.mock("../../../extensions/copilot-usage/approvals.service", () => ({
  createApproval: jest.fn(),
  updateApproval: jest.fn(),
  deleteApproval: jest.fn(),
}));

import routes from "../copilotUsage.route";
import { requireCopilotResults } from "../../../extensions/copilot-usage/copilotUsage.ctrl";
import * as approvals from "../../../extensions/copilot-usage/approvals.service";
import * as connection from "../../../extensions/copilot-usage/connection.service";
import * as credentials from "../../../extensions/copilot-usage/credentials.service";
import * as teams from "../../../extensions/copilot-usage/teams.service";
import * as findingWrites from "../../../extensions/copilot-usage/findings.service";
import * as findings from "../../../extensions/copilot-usage/findingsList.service";
import * as prompts from "../../../extensions/copilot-usage/prompts.service";
import * as purposes from "../../../extensions/copilot-usage/purposes.service";
import * as settings from "../../../extensions/copilot-usage/settings.service";
import * as stats from "../../../extensions/copilot-usage/stats.service";
import { STARTER_PURPOSES } from "../../../extensions/copilot-usage/starterPurposes";
import {
  APP_REGISTRATION_ERRORS,
  COPILOT_USAGE_ERRORS,
  CopilotCredentialsError,
  CopilotUsageError,
  type CopilotCredentialsErrorCode,
  type CopilotUsageErrorCode,
} from "../../../extensions/copilot-usage/copilotUsage.errors";
import { getTranslator } from "../../../utils/i18n.utils";

const ROUTE = "/api/v1/copilot-usage";
const app = express();
app.use(express.json());
app.use(ROUTE, routes);

const VIEW = {
  status: "active",
  status_reason: null,
  tenant_id: "aaaaaaaa-1111-4111-8111-111111111111",
  tenant_admin_email: "admin@contoso.test",
  connected_at: "2026-12-12T10:00:00.000Z",
  notice_confirmed_at: "2026-12-12T09:00:00.000Z",
};
const SETTINGS = {
  ai_app: null,
  llm_key: null,
  daily_limit: 5000,
  retention_days: 90,
  show_employee_names: true,
  notify_owner: true,
  notify_user_ids: null,
};
const TEAM = { id: 1, group_id: "cccccccc-3333-4333-8333-333333333333", name: "A", position: 0 };
const OVERVIEW = { connection: VIEW, teams: [TEAM], settings: SETTINGS, admins: [] };
const PREVIEW = { prompts: [{ id: "p", text: "typed text" }], total: 1 };
const PURPOSE = {
  id: 5,
  name: "Ranking applicants",
  description: "Private description",
  examples: ["Private example"],
  rule: "needs_approval",
  enabled: false,
  owner: { id: 4, name: "Ada", surname: "L" },
  owner_needed: false,
  policy: null,
};
const APPROVAL = {
  id: 7,
  purpose_id: 5,
  use_case: { id: 3, uc_id: "UC-3", title: "Secret use case" },
  group_ids: null as string[] | null,
  starts_on: "2027-01-01",
  ends_on: null as string | null,
  state: "active",
};
/** What the service answers for the log besides the approval: no title. */
const APPROVAL_VALUES = {
  id: 7,
  purpose_id: 5,
  use_case: { id: 3 },
  group_ids: null as string[] | null,
  starts_on: "2027-01-01",
  ends_on: null as string | null,
};
const VIEWER = { userId: 9, role: "Admin" };
const PURPOSES = {
  purposes: [PURPOSE],
  approvals: [APPROVAL],
  teams: [TEAM],
  ai_app: null,
  owners: [],
};
const STARTERS = STARTER_PURPOSES.map(({ key, name, description, examples }) => ({
  key,
  name,
  description,
  examples: [...examples],
}));
const COVERAGE = {
  status: "ready",
  last_finished_at: "2027-01-10T10:00:00.000Z",
  last_run_code: "daily_limit",
  last_check_failed: false,
  automatic_checks: true,
  days: 30,
  prompts: { read: 12, checked: 10, not_checked: 2 },
  by_day: [{ day: "2027-01-10", prompts: 12 }],
  apps: [{ app_class: "Word", prompts: 12 }],
  by_team: [{ name: "Finance", prompts: 12 }],
  people: null as null,
  people_hidden: true,
  people_rounded: false,
  teams_not_found: ["Sales"],
  open_findings: 1,
};
const REGISTRATION = {
  source: "organization",
  clientId: "11111111-2222-3333-4444-555555555555",
  certificateThumbprint: "ab".repeat(32),
  certificateExpiresAt: "2028-01-01T00:00:00.000Z",
  redirectUri: "https://app.example.test/extensions/copilot-usage/callback",
  canEdit: true,
};
const NO_REGISTRATION = {
  ...REGISTRATION,
  source: "none",
  clientId: null,
  certificateThumbprint: null,
  certificateExpiresAt: null,
};
const PEM_CERTIFICATE =
  "-----BEGIN CERTIFICATE-----\nMIIcertificate-body\n-----END CERTIFICATE-----";
const PEM_KEY = "-----BEGIN PRIVATE KEY-----\nMIIkey-body\n-----END PRIVATE KEY-----";
const REGISTRATION_BODY = {
  clientId: REGISTRATION.clientId,
  certificate: PEM_CERTIFICATE,
  privateKey: PEM_KEY,
};
const CODE = "code-value-secret";
const STATE = "state-value-secret";

const FINDINGS = { findings: [{ id: 8 }], total: 1 };
const DISMISSED = { id: 8, outcome: "dismissed_other" };
const FINDING = { id: 8, stored_prompts: 1, apps: [], people: [{ name: "Private Person" }] };
const m = {
  ...connection,
  ...teams,
  ...settings,
  ...prompts,
  ...purposes,
  ...approvals,
  ...findings,
  ...findingWrites,
  getCoverage: stats.getCoverage,
  getAppRegistration: credentials.getAppRegistration,
  saveAppRegistration: credentials.saveAppRegistration,
  removeAppRegistration: credentials.removeAppRegistration,
} as unknown as Record<string, jest.Mock>;

type Case = [
  label: string,
  method: "get" | "put" | "post" | "delete",
  path: string,
  body: unknown,
  service: string,
  args: unknown[],
  data: unknown,
];
const CASES: Case[] = [
  ["GET /coverage", "get", "/coverage", undefined, "getCoverage", [42], COVERAGE],
  ["GET /findings", "get", "/findings", undefined, "listFindings", [42], FINDINGS],
  ["GET /findings/:id", "get", "/findings/8", undefined, "getFindingDetails", [42, 8], FINDING],
  [
    "POST /findings/:id/dismiss",
    "post",
    "/findings/8/dismiss",
    { reason: "other" },
    "dismissFinding",
    [42, 8, { reason: "other" }],
    DISMISSED,
  ],
  [
    "GET /settings",
    "get",
    "/settings",
    undefined,
    "getOverview",
    [42],
    { ...OVERVIEW, prompt_preview: false },
  ],
  [
    "PUT /settings",
    "put",
    "/settings",
    { daily_limit: 5000 },
    "saveSettings",
    [42, { daily_limit: 5000 }],
    SETTINGS,
  ],
  [
    "PUT /teams",
    "put",
    "/teams",
    [{ group_id: TEAM.group_id, name: "A" }],
    "saveTeams",
    [42, [{ group_id: TEAM.group_id, name: "A" }]],
    [TEAM],
  ],
  [
    "POST /teams/check",
    "post",
    "/teams/check",
    { group_id: TEAM.group_id },
    "checkTeam",
    [42, TEAM.group_id],
    { members: 12 },
  ],
  [
    "POST /prompts/preview",
    "post",
    "/prompts/preview",
    { period: "30d" },
    "previewPrompts",
    [42, 9, { period: "30d" }, true],
    PREVIEW,
  ],
  ["POST /connection/notice", "post", "/connection/notice", {}, "confirmNotice", [42, 9], VIEW],
  [
    "POST /connection/sign-in",
    "post",
    "/connection/sign-in",
    {},
    "startSignIn",
    [42, 9],
    { url: "https://login.example.test/" },
  ],
  [
    "POST /connection/sign-in/complete",
    "post",
    "/connection/sign-in/complete",
    { code: CODE, state: STATE, tenant: "x" },
    "completeSignIn",
    [42, 9, { code: CODE, state: STATE }],
    { consent_url: "https://login.example.test/consent" },
  ],
  [
    "POST /connection/consent/complete",
    "post",
    "/connection/consent/complete",
    { state: STATE, tenant: "x" },
    "completeConsent",
    [42, 9, { state: STATE }],
    VIEW,
  ],
  ["POST /connection/check", "post", "/connection/check", {}, "checkConnection", [42], VIEW],
  ["DELETE /connection", "delete", "/connection", undefined, "disconnect", [42, 9], VIEW],
  [
    "GET /app-registration",
    "get",
    "/app-registration",
    undefined,
    "getAppRegistration",
    [42],
    REGISTRATION,
  ],
  [
    "PUT /app-registration",
    "put",
    "/app-registration",
    { ...REGISTRATION_BODY, source: "deployment" },
    "saveAppRegistration",
    [42, REGISTRATION_BODY],
    REGISTRATION,
  ],
  [
    "DELETE /app-registration",
    "delete",
    "/app-registration",
    undefined,
    "removeAppRegistration",
    [42],
    NO_REGISTRATION,
  ],
  ["GET /purposes", "get", "/purposes", undefined, "getPurposesOverview", [42, VIEWER], PURPOSES],
  [
    "POST /purposes",
    "post",
    "/purposes",
    { name: "A" },
    "createPurpose",
    [42, { name: "A" }],
    PURPOSE,
  ],
  [
    "POST /purposes/starter",
    "post",
    "/purposes/starter",
    {},
    "addStarterPurposes",
    [42, STARTERS],
    [PURPOSE],
  ],
  [
    "PUT /purposes/:id",
    "put",
    "/purposes/5",
    { enabled: true },
    "updatePurpose",
    [42, 5, { enabled: true }],
    PURPOSE,
  ],
  ["DELETE /purposes/:id", "delete", "/purposes/5", undefined, "deletePurpose", [42, 5], PURPOSE],
  [
    "POST /approvals",
    "post",
    "/approvals",
    { purpose_id: 5 },
    "createApproval",
    [42, VIEWER, { purpose_id: 5 }],
    APPROVAL,
  ],
  [
    "PUT /approvals/:id",
    "put",
    "/approvals/7",
    { ends_on: null },
    "updateApproval",
    [42, VIEWER, 7, { ends_on: null }],
    APPROVAL,
  ],
  [
    "DELETE /approvals/:id",
    "delete",
    "/approvals/7",
    undefined,
    "deleteApproval",
    [42, 7],
    { id: 7 },
  ],
];
const permissionOf = (label: string) =>
  /\/(purposes|approvals|coverage|findings)/.test(label) ? "organization.admin" : "extension.admin";

const anonymous = ([, method, path, body]: Case) => {
  const req = request(app)[method](`${ROUTE}${path}`);
  return body === undefined ? req : req.send(body as object);
};
const send = (c: Case) => anonymous(c).set("authorization", "Bearer t");
const byLabel = (label: string) => CASES.find((c) => c[0] === label) as Case;
const withBody = (label: string, body: unknown): Case => {
  const c = [...byLabel(label)] as Case;
  c[3] = body;
  return c;
};
const noServiceCalled = () => {
  const mocks = Object.values(m).filter((value) => jest.isMockFunction(value));
  expect(mocks).toHaveLength(27);
  for (const mock of mocks) expect(mock).not.toHaveBeenCalled();
};

const saved = { ...process.env };
const COPILOT_ENV = [
  "COPILOT_USAGE_CLIENT_ID",
  "COPILOT_USAGE_CERTIFICATE",
  "COPILOT_USAGE_PRIVATE_KEY",
  "COPILOT_USAGE_HASH_KEY",
];
beforeEach(() => {
  jest.resetAllMocks();
  Object.assign(process.env, {
    COPILOT_USAGE_CLIENT_ID: "id",
    COPILOT_USAGE_CERTIFICATE: "cert",
    COPILOT_USAGE_PRIVATE_KEY: "key",
    COPILOT_USAGE_HASH_KEY: "hash",
  });
  const { ExtensionModel } = jest.requireMock(
    "../../../domain.layer/models/extension/extension.model",
  );
  ExtensionModel.findByKey.mockResolvedValue({ id: 90 });
  mockEnablement.mockResolvedValue({ enabled: true });
  m.getCoverage.mockResolvedValue(COVERAGE);
  m.listFindings.mockResolvedValue(FINDINGS);
  m.getFindingDetails.mockResolvedValue(FINDING);
  m.dismissFinding.mockResolvedValue(DISMISSED);
  m.getOverview.mockResolvedValue(OVERVIEW);
  m.saveSettings.mockResolvedValue({ before: SETTINGS, after: SETTINGS });
  m.saveTeams.mockResolvedValue({ before: [TEAM], after: [TEAM] });
  m.checkTeam.mockResolvedValue({ members: 12 });
  m.previewPrompts.mockResolvedValue(PREVIEW);
  m.getConnection.mockResolvedValue(VIEW);
  m.startSignIn.mockResolvedValue({ url: "https://login.example.test/" });
  m.completeSignIn.mockResolvedValue({ consentUrl: "https://login.example.test/consent" });
  m.completeConsent.mockResolvedValue(VIEW);
  m.checkConnection.mockResolvedValue(VIEW);
  m.getAppRegistration.mockResolvedValue(REGISTRATION);
  m.saveAppRegistration.mockResolvedValue(REGISTRATION);
  m.removeAppRegistration.mockResolvedValue(NO_REGISTRATION);
  m.getPurposesOverview.mockResolvedValue(PURPOSES);
  m.createPurpose.mockResolvedValue(PURPOSE);
  m.updatePurpose.mockResolvedValue({ before: PURPOSE, after: PURPOSE });
  m.deletePurpose.mockResolvedValue(PURPOSE);
  m.addStarterPurposes.mockResolvedValue([PURPOSE]);
  m.createApproval.mockResolvedValue(APPROVAL);
  m.updateApproval.mockResolvedValue({ before: APPROVAL_VALUES, after: APPROVAL });
  m.deleteApproval.mockResolvedValue(APPROVAL_VALUES);
});
afterAll(() => {
  process.env = saved;
});

/** Every registered route with its own handlers, without those of the router. */
const registered: Array<{ label: string; handlers: unknown[] }> = (routes as any).stack
  .filter((layer: any) => layer.route)
  .flatMap(({ route }: any) =>
    Object.keys(route.methods).map((method) => ({
      label: `${method.toUpperCase()} ${route.path}`,
      handlers: route.stack.map((layer: any) => layer.handle),
    })),
  );
/** Open to every member: it answers what the caller may open. */
const WITHOUT_PERMISSION = "GET /access";

// A route added without a case here would miss the token, permission and credential checks below.
it("has a case for every registered route but the one that needs no permission", () => {
  expect(registered.map(({ label }) => label).sort()).toEqual(
    [...CASES.map((c) => c[0]), WITHOUT_PERMISSION].sort(),
  );
});

it("guards every other route before its handler, and the results with requireCopilotResults", () => {
  const unguarded = registered.filter(({ handlers }) => handlers.length < 2);
  expect(unguarded.map(({ label }) => label)).toEqual([WITHOUT_PERMISSION]);
  const behindResults = registered.filter(({ handlers }) => handlers[0] === requireCopilotResults);
  expect(behindResults.map(({ label }) => label)).toEqual([
    "GET /coverage",
    "GET /findings",
    "GET /findings/:id",
    "POST /findings/:id/dismiss",
  ]);
});

describe.each(CASES)("%s", (...c) => {
  const [label, , , , service, args, data] = c;

  it(`needs exactly ${permissionOf(label)}`, async () => {
    const needed = permissionOf(label);
    const other = needed === "extension.admin" ? "organization.admin" : "extension.admin";
    expect((await send(c).set("x-role", other)).status).toBe(403);
    noServiceCalled();
    expect((await send(c).set("x-role", needed)).status).toBe(200);
  });

  it("answers an Admin", async () => {
    const res = await send(c);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "OK", data });
    expect(m[service]).toHaveBeenCalledTimes(1);
    expect(m[service]).toHaveBeenCalledWith(...args);
  });

  it("needs a token", async () => {
    expect((await anonymous(c)).status).toBe(401);
    noServiceCalled();
  });

  it.each(["Editor", "Reviewer", "Auditor"])("refuses %s", async (role) => {
    expect((await send(c).set("x-role", role)).status).toBe(403);
    noServiceCalled();
  });

  it("answers an Admin without any deployment credential", async () => {
    for (const name of COPILOT_ENV) delete process.env[name];
    expect((await send(c)).status).toBe(200);
    expect(m[service]).toHaveBeenCalledTimes(1);
  });

  it.each([null, { enabled: false }])("is refused when not enabled (%j)", async (row) => {
    mockEnablement.mockResolvedValue(row);
    expect((await send(c)).status).toBe(403);
    noServiceCalled();
  });

  it("answers a refusal with its status, message and code", async () => {
    m[service].mockRejectedValue(new CopilotUsageError("sync_in_progress"));
    const res = await send(c);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      message: "Conflict",
      data: {
        message: "A sync is running. Try again when it has finished",
        code: "sync_in_progress",
      },
    });
    expect(mockEvent).not.toHaveBeenCalled();
  });

  it("never echoes or logs an unexpected error's message", async () => {
    const error = Object.assign(new Error(`insert failed near '${STATE}' ${CODE}`), {
      name: "SequelizeDatabaseError",
      original: { code: "40P01" },
    });
    m[service].mockRejectedValue(error);
    const res = await send(c).set("x-lang", "de");
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      message: "Internal Server Error",
      error: getTranslator("de")("Internal server error"),
    });
    const logged = JSON.stringify([mockFileLog.mock.calls, mockEvent.mock.calls]);
    expect(logged).toContain("SequelizeDatabaseError 40P01");
    for (const secret of [STATE, CODE, "insert failed"]) expect(logged).not.toContain(secret);
  });
});

describe("access", () => {
  const ask = (path: "/access" | "/coverage" | "/findings" | "/findings/8", role: string) =>
    request(app).get(`${ROUTE}${path}`).set("authorization", "Bearer t").set("x-role", role);
  const NOTHING = { settings: false, purposes: false, results: false, prompt_preview: false };
  afterEach(() => {
    delete process.env.COPILOT_USAGE_PROMPT_PREVIEW_ORG_IDS;
  });

  // With the preview on, it goes with the settings.
  it.each([
    ["Admin", { settings: true, purposes: true, results: true, prompt_preview: true }],
    ["extension.admin", { ...NOTHING, settings: true, prompt_preview: true }],
    ["organization.admin", { ...NOTHING, purposes: true, results: true }],
    ["Reviewer", NOTHING],
    ["Editor", NOTHING],
    ["Auditor", NOTHING],
    ["No such role", NOTHING],
  ])("of %s", async (role, access) => {
    process.env.COPILOT_USAGE_PROMPT_PREVIEW_ORG_IDS = "42";
    const res = await ask("/access", role);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "OK", data: access });
    // The results open for exactly those who are told so.
    for (const path of ["/coverage", "/findings", "/findings/8"] as const) {
      expect((await ask(path, role)).status).toBe(access.results ? 200 : 403);
    }
  });

  it("has no preview while the deployment does not offer it", async () => {
    expect((await ask("/access", "Admin")).body.data).toEqual({
      settings: true,
      purposes: true,
      results: true,
      prompt_preview: false,
    });
  });

  it("needs a token and the extension on, not the deployment's credentials", async () => {
    expect((await request(app).get(`${ROUTE}/access`)).status).toBe(401);
    expect((await ask("/access", "Admin").set("x-org", "43")).status).toBe(200);
    for (const name of COPILOT_ENV) delete process.env[name];
    expect((await ask("/access", "Admin")).status).toBe(200);
    mockEnablement.mockResolvedValue({ enabled: false });
    expect((await ask("/access", "Admin")).status).toBe(403);
  });

  it("keeps the employees of a finding out of every cache", async () => {
    expect((await ask("/findings/8", "Admin")).headers["cache-control"]).toBe("no-store");
  });

  it("refuses the coverage with a code and a translated message", async () => {
    const messages = [];
    for (const lang of ["en", "de", "fr"]) {
      const res = await ask("/coverage", "Editor").set("x-lang", lang);
      expect(res.status).toBe(403);
      expect(res.body.data.code).toBe("results_not_allowed");
      messages.push(res.body.data.message);
    }
    expect(new Set(messages).size).toBe(3);
    expect(m.getCoverage).not.toHaveBeenCalled();
  });
});

describe("messages", () => {
  const codes = Object.keys(COPILOT_USAGE_ERRORS) as CopilotUsageErrorCode[];

  it("use the words of the page: sensitive use and not allowed", () => {
    const messages = Object.values(COPILOT_USAGE_ERRORS).map(([, english]) => english);
    expect(messages.filter((english) => /purpose|prohibited/i.test(english))).toEqual([]);
  });

  it.each(codes)("translates %s", async (code) => {
    const [status, english] = COPILOT_USAGE_ERRORS[code];
    m.getOverview.mockRejectedValue(new CopilotUsageError(code));
    const answers = [];
    for (const lang of ["en", "de", "fr"]) {
      const res = await send(byLabel("GET /settings")).set("x-lang", lang);
      expect(res.status).toBe(status);
      // The envelope of every route: `data` for a 4xx, `error` for a 5xx.
      const detail = status < 500 ? res.body.data : res.body.error;
      expect(detail.code).toBe(code);
      answers.push(detail.message);
    }
    expect(answers[0]).toBe(english);
    expect(new Set(answers).size).toBe(3);
  });
});

describe("app registration", () => {
  const put = (body: unknown) => send(withBody("PUT /app-registration", body));
  const codes = Object.keys(APP_REGISTRATION_ERRORS) as CopilotCredentialsErrorCode[];

  it("GET returns the view for an Admin", async () => {
    const res = await send(byLabel("GET /app-registration"));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(REGISTRATION);
    expect(m.getAppRegistration).toHaveBeenCalledWith(42);
  });

  it.each(["Editor", "Reviewer", "Auditor", "organization.admin"])(
    "PUT refuses a non-Admin (%s) with 403",
    async (role) => {
      expect((await put(REGISTRATION_BODY).set("x-role", role)).status).toBe(403);
      expect(m.saveAppRegistration).not.toHaveBeenCalled();
    },
  );

  it("PUT while connected answers 409 disconnect_first", async () => {
    m.saveAppRegistration.mockRejectedValue(new CopilotCredentialsError("disconnect_first"));
    const res = await put(REGISTRATION_BODY);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      message: "Conflict",
      data: {
        message:
          "Disconnect Microsoft 365 before you change the client ID or remove the app registration.",
        code: "disconnect_first",
      },
    });
    expect(mockEvent).not.toHaveBeenCalled();
  });

  it("PUT renewing the certificate while connected answers 200 with the view", async () => {
    m.saveAppRegistration.mockResolvedValue(REGISTRATION);
    const res = await put(REGISTRATION_BODY);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(REGISTRATION);
    expect(m.saveAppRegistration).toHaveBeenCalledWith(42, REGISTRATION_BODY);
  });

  it("DELETE while connected answers 409 disconnect_first", async () => {
    m.removeAppRegistration.mockRejectedValue(new CopilotCredentialsError("disconnect_first"));
    const res = await send(byLabel("DELETE /app-registration"));
    expect(res.status).toBe(409);
    expect(res.body.data.code).toBe("disconnect_first");
  });

  it("PUT with a mismatched key answers 400 key_mismatch", async () => {
    m.saveAppRegistration.mockRejectedValue(new CopilotCredentialsError("key_mismatch"));
    const res = await put(REGISTRATION_BODY);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      message: "Bad Request",
      data: {
        message: "The private key does not belong to this certificate.",
        code: "key_mismatch",
      },
    });
  });

  it.each(codes)("translates %s with its status", async (code) => {
    const [status, english] = APP_REGISTRATION_ERRORS[code];
    m.saveAppRegistration.mockRejectedValue(new CopilotCredentialsError(code));
    const answers = [];
    for (const lang of ["en", "de", "fr"]) {
      const res = await put(REGISTRATION_BODY).set("x-lang", lang);
      expect(res.status).toBe(status);
      expect(res.body.data.code).toBe(code);
      answers.push(res.body.data.message);
    }
    expect(answers[0]).toBe(english);
    expect(new Set(answers).size).toBe(3);
  });

  it("response never contains BEGIN CERTIFICATE or PRIVATE KEY", async () => {
    // Even a service that wrongly echoed the input: the controller sends the view's fields only.
    m.saveAppRegistration.mockResolvedValue({ ...REGISTRATION, ...REGISTRATION_BODY });
    const saved = await put(REGISTRATION_BODY);
    m.saveAppRegistration.mockRejectedValue(new CopilotCredentialsError("key_mismatch"));
    const refused = await put(REGISTRATION_BODY);
    const read = await send(byLabel("GET /app-registration"));
    for (const res of [saved, refused, read]) {
      expect(res.text).not.toMatch(/BEGIN CERTIFICATE|PRIVATE KEY|certificate-body|key-body/);
    }
    expect(saved.body.data).toEqual(REGISTRATION);
    const logged = JSON.stringify([mockFileLog.mock.calls, mockEvent.mock.calls]);
    expect(logged).not.toMatch(/BEGIN|PRIVATE KEY|certificate-body|key-body/);
  });

  it("records a save and a removal with the client id and thumbprint only", async () => {
    await put(REGISTRATION_BODY);
    await send(byLabel("DELETE /app-registration"));
    expect(mockEvent.mock.calls.map(([type, text]) => [type, text])).toEqual([
      [
        "Update",
        `Saved the Microsoft app registration of Copilot usage: client ID ${REGISTRATION.clientId}, thumbprint ${REGISTRATION.certificateThumbprint}`,
      ],
      ["Delete", "Removed the Microsoft app registration of Copilot usage"],
    ]);
  });

  it.each([
    ["no body", undefined],
    ["a list", [REGISTRATION_BODY]],
    ["a missing field", { clientId: REGISTRATION.clientId, certificate: PEM_CERTIFICATE }],
    ["a number", { ...REGISTRATION_BODY, clientId: 5 }],
    ["null", { ...REGISTRATION_BODY, privateKey: null }],
    ["an object", { ...REGISTRATION_BODY, certificate: { pem: PEM_CERTIFICATE } }],
    ["a field over 20,000 characters", { ...REGISTRATION_BODY, certificate: "a".repeat(20001) }],
  ])("PUT refuses %s with 400 invalid_app_registration", async (_label, body) => {
    const res = await put(body);
    expect(res.status).toBe(400);
    expect(res.body.data.code).toBe("invalid_app_registration");
    expect(m.saveAppRegistration).not.toHaveBeenCalled();
  });

  it("PUT accepts fields of exactly 20,000 characters and leaves their check to the service", async () => {
    const body = { ...REGISTRATION_BODY, privateKey: "k".repeat(20000) };
    expect((await put(body)).status).toBe(200);
    expect(m.saveAppRegistration).toHaveBeenCalledWith(42, body);
  });
});

describe("prompt preview", () => {
  it("forbids caching and never logs what people typed", async () => {
    const res = await send(byLabel("POST /prompts/preview"));
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(JSON.stringify([mockFileLog.mock.calls, mockEvent.mock.calls])).not.toContain("typed");
  });

  it.each([{}, { period: "90d" }, { period: 7, days: 7 }, []])(
    "leaves the body to the service's check (%j)",
    async (body) => {
      await send(withBody("POST /prompts/preview", body));
      expect(m.previewPrompts).toHaveBeenCalledWith(42, 9, body, true);
    },
  );

  it("asks for the results only for somebody who may open them", async () => {
    await send(byLabel("POST /prompts/preview")).set("x-role", "extension.admin");
    expect(m.previewPrompts).toHaveBeenCalledWith(42, 9, { period: "30d" }, false);
  });

  // Only for a listed organization (the caller's is 42); no wildcard, and the old "true" is off.
  it.each([
    ["42", true],
    ["7, 42", true],
    ["7", false],
    ["420", false],
    ["*", false],
    ["true", false],
    ["", false],
  ])("is announced only for a listed organization (%j)", async (value, shown) => {
    process.env.COPILOT_USAGE_PROMPT_PREVIEW_ORG_IDS = value;
    const res = await send(byLabel("GET /settings"));
    delete process.env.COPILOT_USAGE_PROMPT_PREVIEW_ORG_IDS;
    expect(res.body.data.prompt_preview).toBe(shown);
  });
});

describe("request bodies", () => {
  it.each([undefined, {}, [], { code: 5, state: ["x"] }, { code: null, state: {} }])(
    "passes anything but strings on as empty (%j)",
    async (body) => {
      await send(withBody("POST /connection/sign-in/complete", body));
      expect(m.completeSignIn).toHaveBeenCalledWith(42, 9, { code: "", state: "" });
      await send(withBody("POST /connection/consent/complete", body));
      expect(m.completeConsent).toHaveBeenCalledWith(42, 9, { state: "" });
      await send(withBody("POST /teams/check", body));
      expect(m.checkTeam).toHaveBeenCalledWith(42, "");
    },
  );

  it("says only that consent ended in an error, not which", async () => {
    await send(
      withBody("POST /connection/consent/complete", { state: STATE, error: "<b>text</b>" }),
    );
    const [, , input] = m.completeConsent.mock.calls[0];
    expect(input.error).toBeTruthy();
    expect(JSON.stringify(input)).not.toContain("text");
  });
});

it("records a dismissed finding with its id and outcome only", async () => {
  await send(byLabel("POST /findings/:id/dismiss"));
  expect(mockEvent.mock.calls.map(([type, text]) => [type, text])).toEqual([
    ["Update", "Closed Copilot usage finding 8 (dismissed_other)"],
  ]);
});

describe("purposes", () => {
  it("adds the starter list in the caller's language", async () => {
    await send(byLabel("POST /purposes/starter")).set("x-lang", "fr");
    const [, sent] = m.addStarterPurposes.mock.calls[0];
    const fr = getTranslator("fr");
    expect(sent).toEqual(
      STARTERS.map(({ key, name, description, examples }) => ({
        key,
        name: fr(name),
        description: fr(description),
        examples: examples.map((example) => fr(example)),
      })),
    );
    expect(sent[0].name).not.toBe(STARTERS[0].name);
  });

  it.each(["abc", "5x", "0x5", "-5", "1e1", "99999999999999999999"])(
    "passes the id %s on as one that cannot exist",
    async (id) => {
      const c = [...byLabel("DELETE /purposes/:id")] as Case;
      c[2] = `/purposes/${id}`;
      await send(c);
      expect(m.deletePurpose).toHaveBeenCalledWith(42, 0);
    },
  );

  it("records an added, changed and deleted purpose without its texts", async () => {
    await send(byLabel("POST /purposes"));
    await send(byLabel("POST /purposes/starter"));
    m.updatePurpose.mockResolvedValue({
      before: PURPOSE,
      after: {
        id: 5,
        name: "Secret name",
        description: "Other description",
        examples: [],
        rule: "prohibited",
        enabled: true,
        owner: { ...PURPOSE.owner, id: 6 },
        owner_needed: false,
        policy: { id: 8, title: "Secret policy" },
      },
    });
    await send(byLabel("PUT /purposes/:id"));
    await send(byLabel("DELETE /purposes/:id"));
    expect(mockEvent.mock.calls.map(([type, text]) => [type, text])).toEqual([
      ["Create", "Added Copilot usage sensitive use 5 (rule: needs_approval, enabled: false)"],
      ["Create", "Added Copilot usage sensitive use 5 (rule: needs_approval, enabled: false)"],
      [
        "Update",
        "Updated Copilot usage sensitive use 5: name, description, examples, owner, policy, rule from needs_approval to prohibited, enabled from false to true",
      ],
      ["Delete", "Deleted Copilot usage sensitive use 5 (rule: needs_approval, enabled: false)"],
    ]);
    expect(JSON.stringify(mockFileLog.mock.calls)).not.toMatch(/Private|Secret|Other/);
  });

  it("records nothing when nothing changed, nothing was added or the change is refused", async () => {
    await send(byLabel("PUT /purposes/:id"));
    m.addStarterPurposes.mockResolvedValue([]);
    await send(byLabel("POST /purposes/starter"));
    m.updatePurpose.mockRejectedValue(new CopilotUsageError("owner_required"));
    await send(byLabel("PUT /purposes/:id"));
    expect(mockEvent).not.toHaveBeenCalled();
  });
});

describe("approvals", () => {
  it("are recorded with ids and dates, never with the title of the use case", async () => {
    await send(byLabel("POST /approvals"));
    m.updateApproval.mockResolvedValue({
      before: APPROVAL_VALUES,
      after: {
        ...APPROVAL,
        purpose_id: 6,
        use_case: { id: 4, uc_id: "UC-4", title: "Secret other" },
        group_ids: [TEAM.group_id, "group-2"],
        starts_on: "2027-02-01",
        ends_on: "2027-06-30",
      },
    });
    await send(byLabel("PUT /approvals/:id"));
    await send(byLabel("DELETE /approvals/:id"));
    expect(mockEvent.mock.calls.map(([type, text]) => [type, text])).toEqual([
      [
        "Create",
        "Added Copilot usage approval 7 (sensitive use 5, use case 3, groups: all, from 2027-01-01 to no end)",
      ],
      [
        "Update",
        `Updated Copilot usage approval 7: sensitive use from 5 to 6, use case from 3 to 4, groups from all to (${TEAM.group_id}, group-2), start from 2027-01-01 to 2027-02-01, end from none to 2027-06-30`,
      ],
      [
        "Delete",
        "Deleted Copilot usage approval 7 (sensitive use 5, use case 3, groups: all, from 2027-01-01 to no end)",
      ],
    ]);
    expect(JSON.stringify([mockEvent.mock.calls, mockFileLog.mock.calls])).not.toContain("Secret");
  });

  it("are not recorded when nothing changed, the order of the groups included", async () => {
    expect((await send(byLabel("PUT /approvals/:id"))).status).toBe(200);
    m.updateApproval.mockResolvedValue({
      before: { ...APPROVAL_VALUES, group_ids: ["group-1", "group-2"] },
      after: { ...APPROVAL, group_ids: ["group-2", "group-1"] },
    });
    expect((await send(byLabel("PUT /approvals/:id"))).status).toBe(200);
    expect(mockEvent).not.toHaveBeenCalled();
  });

  it("are not recorded when the change is refused", async () => {
    m.updateApproval.mockRejectedValue(new CopilotUsageError("not_a_member"));
    const refused = await send(byLabel("PUT /approvals/:id"));
    expect(refused.status).toBe(403);
    expect(refused.body.data).toEqual({
      message: "User does not belong to this organization",
      code: "not_a_member",
    });
    m.createApproval.mockRejectedValue(new CopilotUsageError("use_case_not_approved"));
    expect((await send(byLabel("POST /approvals"))).status).toBe(409);
    m.deleteApproval.mockRejectedValue(new CopilotUsageError("approval_not_found"));
    expect((await send(byLabel("DELETE /approvals/:id"))).status).toBe(404);
    expect(mockEvent).not.toHaveBeenCalled();
  });
});

describe("event log", () => {
  it("records each changed setting with its old and new value", async () => {
    m.saveSettings.mockResolvedValue({
      before: { ...SETTINGS, ai_app: { id: 3, name: "Copilot" } },
      after: {
        ...SETTINGS,
        daily_limit: 700,
        show_employee_names: false,
        llm_key: { id: 8, provider: "OpenAI", model: "gpt-4o" },
      },
    });
    await send(byLabel("PUT /settings"));
    expect(mockEvent.mock.calls).toEqual([
      [
        "Update",
        "Updated Copilot usage settings: AI app from 3 to none, LLM key from none to 8, daily limit from 5000 to 700, show employee names from true to false",
        9,
        42,
      ],
    ]);
  });

  it("records nothing when no setting changed", async () => {
    await send(byLabel("PUT /settings"));
    expect(mockEvent).not.toHaveBeenCalled();
    expect(mockLedger).not.toHaveBeenCalled();
  });

  it("puts a changed retention period in the audit ledger, and no other setting", async () => {
    m.saveSettings.mockResolvedValue({
      before: SETTINGS,
      after: { ...SETTINGS, retention_days: 30, daily_limit: 700 },
    });
    await send(byLabel("PUT /settings"));
    m.saveSettings.mockResolvedValue({
      before: SETTINGS,
      after: { ...SETTINGS, daily_limit: 700 },
    });
    await send(byLabel("PUT /settings"));
    expect(mockLedger.mock.calls).toEqual([
      [
        {
          organizationId: 42,
          entryType: "event_log",
          userId: 9,
          eventType: "Update",
          entityType: "data_retention",
          description: "Copilot usage findings retention changed from 90 days to 30 days",
        },
      ],
    ]);
  });

  it("records who is notified by id, and nothing for the same people in another order", async () => {
    const save = async (before: number[] | null, after: number[] | null) => {
      m.saveSettings.mockResolvedValue({
        before: { ...SETTINGS, notify_user_ids: before },
        after: { ...SETTINGS, notify_user_ids: after },
      });
      await send(byLabel("PUT /settings"));
    };
    await save(null, [5, 4]);
    await save([5, 4], [4, 5]);
    await save([4, 5], []);
    expect(mockEvent.mock.calls.map(([, text]) => text)).toEqual([
      "Updated Copilot usage settings: notified users from all Admins to 4 and 5",
      "Updated Copilot usage settings: notified users from 4 and 5 to none",
    ]);
  });

  it("records the old and the new teams, with names quoted", async () => {
    const other = { ...TEAM, id: 2, group_id: "other-group", name: "Two\nlines" };
    m.saveTeams.mockResolvedValue({ before: [TEAM], after: [other, TEAM] });
    await send(byLabel("PUT /teams"));
    const team = `"${TEAM.name}" (${TEAM.group_id})`;
    expect(mockEvent.mock.calls).toEqual([
      [
        "Update",
        `Updated Copilot usage teams: from ${team} to "Two\\nlines" (other-group), ${team}`,
        9,
        42,
      ],
    ]);
  });

  it("records nothing when the teams are saved unchanged or the save is refused", async () => {
    await send(byLabel("PUT /teams"));
    m.saveTeams.mockRejectedValue(new CopilotUsageError("not_connected"));
    await send(byLabel("PUT /teams"));
    m.saveTeams.mockRejectedValue(new Error("boom"));
    await send(byLabel("PUT /teams"));
    expect(mockEvent).not.toHaveBeenCalled();
  });

  it.each(CASES.map((c) => c[0]).filter((l) => /connection|teams\/check/.test(l)))(
    "leaves %s to the service's own audit entry, and logs no code or state",
    async (label) => {
      await send(byLabel(label));
      expect(mockEvent).not.toHaveBeenCalled();
      const logged = JSON.stringify(mockFileLog.mock.calls);
      expect(logged).not.toContain(CODE);
      expect(logged).not.toContain(STATE);
    },
  );
});
