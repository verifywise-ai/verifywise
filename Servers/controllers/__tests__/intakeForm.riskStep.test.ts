// Servers/controllers/__tests__/intakeForm.riskStep.test.ts
import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { createHmac } from "crypto";

// intakeForm.ctrl.ts throws at import without a signing secret (CI's coverage
// job sets none), so set one before the controller is required below.
process.env.JWT_SECRET = process.env.JWT_SECRET || "intake-risk-step-test-secret";

jest.mock("../../utils/intakeForm.utils", () => ({
  getTenantByPublicId: jest.fn(),
  getTenantHashBySlug: jest.fn(),
  checkRateLimitQuery: jest.fn(),
  getFormByPublicIdQuery: jest.fn(),
  getActivePublicFormQuery: jest.fn(),
  getIntakeFormByIdQuery: jest.fn(),
  createSubmissionQuery: jest.fn(),
  getSubmissionByIdQuery: jest.fn(),
  approveSubmissionQuery: jest.fn(),
  setDecisionRecordQuery: jest.fn<any>().mockResolvedValue(undefined),
  updateSubmissionRiskQuery: jest.fn<any>().mockResolvedValue(undefined),
  updateSubmissionRiskOverrideQuery: jest.fn<any>().mockResolvedValue(undefined),
  updateIntakeFormQuery: jest.fn<any>().mockResolvedValue({ id: 1 }),
  createIntakeFormQuery: jest.fn<any>().mockResolvedValue({ id: 1 }),
}));
jest.mock("../../utils/euAiActClassification.utils", () => ({
  insertClassificationRunQuery: jest.fn(),
  getLatestRunForSubmissionQuery: jest.fn(),
}));
jest.mock("../../utils/project.utils", () => ({ createNewProjectQuery: jest.fn() }));
// Approving a use case reads the org's use case defaults (#5192): none set
// unless a test sets mockUseCaseDefaults.
let mockUseCaseDefaults: { default_geography: number | null; default_framework_ids: number[] } = {
  default_geography: null,
  default_framework_ids: [],
};
const mockAddFramework = jest.fn<any>();
const mockBuildFramework = jest.fn<any>();
jest.mock("../../utils/useCaseOrgSettings.utils", () => ({
  getUseCaseOrgSettings: async (organizationId: number) => ({
    organization_id: organizationId,
    ...mockUseCaseDefaults,
  }),
}));
jest.mock("../../utils/framework.utils", () => ({
  addFrameworkToProjectQuery: (...args: unknown[]) => mockAddFramework(...args),
  buildProjectFrameworkQuery: (...args: unknown[]) => mockBuildFramework(...args),
}));
jest.mock("../../utils/modelInventory.utils", () => ({ createNewModelInventoryQuery: jest.fn() }));
jest.mock("../../utils/useCaseChangeHistory.utils", () => ({
  recordMultipleFieldChanges: jest.fn<any>().mockResolvedValue(undefined),
  recordUseCaseCreation: jest.fn<any>().mockResolvedValue(undefined),
}));
jest.mock("../../services/intakeFormEmail.service", () => ({
  sendSubmissionReceivedEmail: jest.fn<any>().mockResolvedValue(undefined),
  sendNewSubmissionAdminNotification: jest.fn<any>().mockResolvedValue(undefined),
  sendSubmissionApprovedEmail: jest.fn<any>().mockResolvedValue(undefined),
  sendSubmissionRejectedEmail: jest.fn<any>().mockResolvedValue(undefined),
}));
jest.mock("../../services/intakeScoring/enqueue", () => ({
  enqueueIntakeAssessment: jest.fn<any>().mockResolvedValue(undefined),
}));
jest.mock("../../services/intakeLLM.service", () => ({
  generateSuggestedQuestions: jest.fn(),
  generateFieldGuidance: jest.fn(),
}));
jest.mock("../../utils/aiTrustCentre.utils", () => ({ getCompanyLogoQuery: jest.fn() }));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));
jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn<any>().mockResolvedValue(undefined),
  logFailure: jest.fn<any>().mockResolvedValue(undefined),
}));
jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_, err) => (err as Error).message),
}));
jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (d: any) => ({ message: "OK", data: d }),
    201: (d: any) => ({ message: "Created", data: d }),
    400: (d: any) => ({ message: "Bad Request", data: d }),
    404: (d: any) => ({ message: "Not Found", data: d }),
    429: (d: any) => ({ message: "Too Many Requests", data: d }),
    500: (d: any) => ({ message: "Internal Server Error", data: d }),
  },
}));
jest.mock("../../utils/intakeTierSuggestion.utils", () => ({
  setTierSuggestionResponseQuery: jest.fn<any>().mockResolvedValue(undefined),
}));
jest.mock("../../database/db", () => ({
  sequelize: {
    transaction: jest.fn<any>().mockResolvedValue({ commit: jest.fn(), rollback: jest.fn() }),
  },
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const ctrl = require("../intakeForm.ctrl") as typeof import("../intakeForm.ctrl");
const intake = require("../../utils/intakeForm.utils");
const runs = require("../../utils/euAiActClassification.utils");
const tierResponses = require("../../utils/intakeTierSuggestion.utils");
const projects = require("../../utils/project.utils");
const history = require("../../utils/useCaseChangeHistory.utils");
const fileLogger = require("../../utils/logger/fileLogger").default;
const trustCentre = require("../../utils/aiTrustCentre.utils");
/* eslint-enable @typescript-eslint/no-require-imports */

/** Same format as the controller's private createSignedToken. */
const sign = (payload: object) => {
  const data = JSON.stringify(payload);
  const secret = (process.env.JWT_SECRET || process.env.ENCRYPTION_KEY)!;
  const signature = createHmac("sha256", secret).update(data).digest("hex");
  return Buffer.from(JSON.stringify({ data, signature })).toString("base64");
};
const req = (overrides: any = {}) => ({
  userId: 7,
  organizationId: 5,
  ip: "127.0.0.1",
  headers: {},
  lang: "en",
  t: (k: string) => k,
  params: {},
  body: {},
  ...overrides,
});
const res = () => {
  const r: any = {};
  r.status = jest.fn<any>().mockReturnValue(r);
  r.json = jest.fn<any>().mockReturnValue(r);
  return r;
};
const ANSWERS = {
  scope: "in_scope",
  role: "deployer",
  art5_practices: ["none"],
  rbi_law_enforcement: "no",
  intimate_content: "no",
  safety_function: "no",
  annex_iii_areas: ["none"],
  transparency: ["interacts"],
};
const FORM = {
  id: 1,
  name: "F",
  entityType: "use_case",
  euAiActRiskStepEnabled: true,
  publicId: "abc",
};

const ROUTES = {
  byId: { handler: ctrl.submitPublicFormByPublicId, params: { publicId: "abc" } },
  bySlug: { handler: ctrl.submitPublicForm, params: { tenantSlug: "t", formSlug: "f" } },
};
const submitBody = (extra: object = {}) => ({
  submitterEmail: "a@b.co",
  formData: {},
  captchaToken: sign({ answer: 4, timestamp: Date.now() }),
  captchaAnswer: 4,
  ...extra,
});
const submit = async (route: keyof typeof ROUTES, body: object) => {
  const r = res();
  await ROUTES[route].handler(req({ params: ROUTES[route].params, body }) as any, r);
  return r;
};

describe("public submit with the EU AI Act step", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    intake.getTenantByPublicId.mockResolvedValue({ orgId: 5 });
    intake.getTenantHashBySlug.mockResolvedValue({ id: 5 });
    intake.checkRateLimitQuery.mockResolvedValue(true);
    intake.getFormByPublicIdQuery.mockResolvedValue(FORM);
    intake.getActivePublicFormQuery.mockResolvedValue(FORM);
    intake.getIntakeFormByIdQuery.mockResolvedValue({
      ...FORM,
      schema: { version: "1.0", fields: [] },
      recipients: [],
      riskTierSystem: "eu_ai_act",
      llmKeyId: null,
    });
    intake.createSubmissionQuery.mockResolvedValue({ id: 99 });
    runs.insertClassificationRunQuery.mockResolvedValue({ id: 1 });
  });

  it.each(["byId", "bySlug"] as const)(
    "%s: 400 when the step is on and answers are missing",
    async (route) => {
      const r = await submit(route, submitBody());
      expect(r.status).toHaveBeenCalledWith(400);
      expect(r.json.mock.calls[0][0].data.step).toBe("eu_ai_act_risk");
      expect(intake.createSubmissionQuery).not.toHaveBeenCalled();
    },
  );

  it.each(["byId", "bySlug"] as const)("%s: 400 for tampered answers", async (route) => {
    const r = await submit(
      route,
      submitBody({ euAiActRiskAnswers: { ...ANSWERS, level: "Minimal risk" } }),
    );
    expect(r.status).toHaveBeenCalledWith(400);
    expect(r.json.mock.calls[0][0].data.step).toBe("eu_ai_act_risk");
    expect(runs.insertClassificationRunQuery).not.toHaveBeenCalled();
  });

  it.each(["byId", "bySlug"] as const)(
    "%s: stores a server-scored run and returns no classification",
    async (route) => {
      const r = await submit(
        route,
        submitBody({ euAiActRiskAnswers: ANSWERS, level: "Minimal risk" }),
      );
      expect(r.status).toHaveBeenCalledWith(201);
      const run = runs.insertClassificationRunQuery.mock.calls[0][0];
      expect(run).toMatchObject({
        intakeSubmissionId: 99,
        useCaseId: null,
        source: "intake",
        createdBy: null,
      });
      expect(run.result.level).toBe("Limited risk");
      expect(run.roles).toEqual(["Deployer"]);
      const data = r.json.mock.calls[0][0].data;
      expect(data).not.toHaveProperty("result");
      expect(data).not.toHaveProperty("level");
    },
  );

  it.each(["byId", "bySlug"] as const)(
    "%s: stores the applicant's response with the server-scored level, not the page's",
    async (route) => {
      const r = res();
      r.locals = { tierSuggestionResponse: { accepted: false, context: "Internal staff only" } };
      await ROUTES[route].handler(
        req({
          params: ROUTES[route].params,
          body: submitBody({ euAiActRiskAnswers: ANSWERS }),
        }) as any,
        r,
      );
      expect(r.status).toHaveBeenCalledWith(201);
      const [submissionId, organizationId, stored] =
        tierResponses.setTierSuggestionResponseQuery.mock.calls[0];
      expect(submissionId).toBe(99);
      expect(organizationId).toBe(5);
      expect(stored).toMatchObject({
        suggestedLevel: "Limited risk",
        questionnaireVersion: 2,
        accepted: false,
        context: "Internal staff only",
      });
    },
  );

  it.each(["byId", "bySlug"] as const)(
    "%s: stores no response through the legacy route",
    async (route) => {
      const r = await submit(route, submitBody({ euAiActRiskAnswers: ANSWERS }));
      expect(r.status).toHaveBeenCalledWith(201);
      expect(tierResponses.setTierSuggestionResponseQuery).not.toHaveBeenCalled();
    },
  );

  it.each(["byId", "bySlug"] as const)(
    "%s: stores nothing when the form has no step",
    async (route) => {
      intake.getFormByPublicIdQuery.mockResolvedValue({ ...FORM, euAiActRiskStepEnabled: false });
      intake.getActivePublicFormQuery.mockResolvedValue({ ...FORM, euAiActRiskStepEnabled: false });
      const r = await submit(route, submitBody());
      expect(r.status).toHaveBeenCalledWith(201);
      expect(runs.insertClassificationRunQuery).not.toHaveBeenCalled();
    },
  );
});

const RUN = {
  id: 3,
  questionnaireVersion: 2,
  role: "Deployer",
  answers: ANSWERS,
  result: {
    questionnaireVersion: 2,
    level: "Limited risk",
    role: "Deployer",
    reasons: [],
    obligations: [],
  },
  createdAt: new Date("2026-10-08T00:00:00Z"),
};
const approve = async (body: object) => {
  const r = res();
  await ctrl.approveSubmission(req({ params: { id: "9" }, body }) as any, r);
  return r;
};

describe("approval with the EU AI Act step", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    intake.getSubmissionByIdQuery.mockResolvedValue({
      id: 9,
      status: "pending",
      formId: 1,
      entityType: "use_case",
      data: {},
      submitterEmail: null,
    });
    intake.getIntakeFormByIdQuery.mockResolvedValue({
      id: 1,
      name: "F",
      schema: { version: "1.0", fields: [] },
    });
    intake.approveSubmissionQuery.mockResolvedValue({ id: 9 });
    projects.createNewProjectQuery.mockResolvedValue({ id: 50 });
    runs.insertClassificationRunQuery.mockResolvedValue({ id: 4 });
  });

  it("gives the new use case both roles from a two-role run", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue({
      ...RUN,
      answers: { ...ANSWERS, role: ["provider", "deployer"] },
    });
    const r = await approve({ confirmedEntityData: { project_title: "P" } });
    expect(r.status).toHaveBeenCalledWith(200);
    expect(projects.createNewProjectQuery.mock.calls[0][0].high_risk_roles).toEqual([
      "Provider",
      "Deployer",
    ]);
    expect(runs.insertClassificationRunQuery.mock.calls[0][0].roles).toEqual([
      "Provider",
      "Deployer",
    ]);
  });

  it("still approves a run saved with a single-role string, as Deployer", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(RUN); // answers.role === "deployer"
    const r = await approve({ confirmedEntityData: { project_title: "P" } });
    expect(r.status).toHaveBeenCalledWith(200);
    expect(projects.createNewProjectQuery.mock.calls[0][0]).toMatchObject({
      ai_risk_classification: "Limited risk",
      high_risk_roles: ["Deployer"],
    });
    expect(projects.createNewProjectQuery.mock.calls[0][2]).toEqual([1]);
  });

  it("keeps the reviewer's role list when the run names no role", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue({
      ...RUN,
      answers: { scope: "research_only" },
      result: { ...RUN.result, level: "Out of scope", role: null },
    });
    await approve({
      confirmedEntityData: { project_title: "P", high_risk_roles: ["Deployer", "Provider"] },
    });
    expect(projects.createNewProjectQuery.mock.calls[0][0].high_risk_roles).toEqual([
      "Provider",
      "Deployer",
    ]);
  });

  it("preview resolves a mapped role question by option label and lists the rest", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(null);
    intake.getSubmissionByIdQuery.mockResolvedValue({
      id: 9,
      status: "pending",
      formId: 1,
      entityType: "use_case",
      data: { f_role: ["opt_1", "opt_2", "deployer"] },
      submitterEmail: null,
    });
    intake.getIntakeFormByIdQuery.mockResolvedValue({
      id: 1,
      name: "F",
      entityType: "use_case",
      schema: {
        version: "1.0",
        fields: [
          {
            id: "f_role",
            type: "multiselect",
            label: "Your role",
            required: false,
            order: 0,
            entityFieldMapping: "type_of_high_risk_role",
            options: [
              { value: "opt_1", label: "Provider" },
              { value: "opt_2", label: "Importer" },
              { value: "deployer", label: "We use it" },
            ],
          },
        ],
      },
    });
    const r = res();
    await ctrl.getSubmissionPreview(req({ params: { id: "9" } }) as any, r);
    const preview = r.json.mock.calls[0][0].data.entityPreview;
    expect(preview.high_risk_roles).toEqual(["Provider", "Deployer"]);
    expect(preview.high_risk_roles_unmatched).toEqual(["Importer"]);
    expect(preview).not.toHaveProperty("type_of_high_risk_role");
  });

  it("preview returns the roles and compares them as a set", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue({
      ...RUN,
      answers: { ...ANSWERS, role: ["deployer", "provider"] },
      result: {
        ...RUN.result,
        level: "Limited risk",
        role: "Provider",
        roles: ["Provider", "Deployer"],
      },
    });
    const r = res();
    await ctrl.getSubmissionPreview(req({ params: { id: "9" } }) as any, r);
    const panel = r.json.mock.calls[0][0].data.euAiActClassification;
    expect(panel.roles).toEqual(["Provider", "Deployer"]);
    expect(panel.changedSinceSubmission).toBe(false);
  });

  it("without a run, approval keeps the reviewer's level and copies no run", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(null);
    const r = await approve({
      confirmedEntityData: { project_title: "P", ai_risk_classification: "high" },
    });
    expect(r.status).toHaveBeenCalledWith(200);
    expect(projects.createNewProjectQuery.mock.calls[0][0].ai_risk_classification).toBe(
      "High risk",
    );
    expect(runs.insertClassificationRunQuery).not.toHaveBeenCalled();
    expect(history.recordMultipleFieldChanges).not.toHaveBeenCalled();
  });

  it("attaches the EU AI Act framework when the approval carries over a run", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(RUN);
    const r = await approve({ confirmedEntityData: { project_title: "P" } });
    expect(r.status).toHaveBeenCalledWith(200);
    expect(projects.createNewProjectQuery.mock.calls[0][2]).toEqual([1]);
    expect(mockBuildFramework).toHaveBeenCalledWith(1, 50, false, 5, expect.anything(), 7);
  });

  it("attaches no framework when there is no run, even if the use case gets a level", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(null);
    const r = await approve({
      confirmedEntityData: { project_title: "P", ai_risk_classification: "limited" },
    });
    expect(r.status).toHaveBeenCalledWith(200);
    expect(projects.createNewProjectQuery.mock.calls[0][0].ai_risk_classification).toBe(
      "Limited risk",
    );
    expect(projects.createNewProjectQuery.mock.calls[0][2]).toEqual([]);
    expect(mockBuildFramework).not.toHaveBeenCalled();
    expect(runs.insertClassificationRunQuery).not.toHaveBeenCalled();
  });

  it("attaches no framework when there is no run and no level", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(null);
    const r = await approve({ confirmedEntityData: { project_title: "P" } });
    expect(r.status).toHaveBeenCalledWith(200);
    expect(projects.createNewProjectQuery.mock.calls[0][2]).toEqual([]);
    expect(mockBuildFramework).not.toHaveBeenCalled();
    expect(mockAddFramework).not.toHaveBeenCalled();
  });

  describe("with the organization's use case defaults", () => {
    beforeEach(() => {
      mockUseCaseDefaults = { default_geography: 2, default_framework_ids: [1, 12] };
      mockAddFramework.mockResolvedValue(true);
    });
    afterEach(() => {
      mockUseCaseDefaults = { default_geography: null, default_framework_ids: [] };
    });

    it("attaches the default frameworks and region when there is no run", async () => {
      runs.getLatestRunForSubmissionQuery.mockResolvedValue(null);
      const r = await approve({ confirmedEntityData: { project_title: "P" } });
      expect(r.status).toHaveBeenCalledWith(200);
      expect(projects.createNewProjectQuery.mock.calls[0][0].geography).toBe(2);
      expect(projects.createNewProjectQuery.mock.calls[0][2]).toEqual([]);
      expect(mockAddFramework.mock.calls.map((c: unknown[]) => [c[0], c[1]])).toEqual([
        [1, 50],
        [12, 50],
      ]);
    });

    it("keeps the submission's own region", async () => {
      runs.getLatestRunForSubmissionQuery.mockResolvedValue(null);
      await approve({ confirmedEntityData: { project_title: "P", geography: "5" } });
      expect(projects.createNewProjectQuery.mock.calls[0][0].geography).toBe(5);
    });

    it("adds the other defaults, not a second EU AI Act, when a run brings it", async () => {
      runs.getLatestRunForSubmissionQuery.mockResolvedValue(RUN);
      const r = await approve({ confirmedEntityData: { project_title: "P" } });
      expect(r.status).toHaveBeenCalledWith(200);
      expect(projects.createNewProjectQuery.mock.calls[0][2]).toEqual([1]);
      expect(mockAddFramework.mock.calls.map((c: unknown[]) => c[0])).toEqual([12]);
    });

    it("still approves when a default framework's setup throws", async () => {
      runs.getLatestRunForSubmissionQuery.mockResolvedValue(null);
      mockAddFramework.mockRejectedValueOnce(new Error("structure seed failed"));
      const r = await approve({ confirmedEntityData: { project_title: "P" } });
      expect(r.status).toHaveBeenCalledWith(200);
      // The second default is still added after the first one failed.
      expect(mockAddFramework).toHaveBeenCalledTimes(2);
    });

    it("still approves when a default framework can no longer be added", async () => {
      runs.getLatestRunForSubmissionQuery.mockResolvedValue(null);
      mockAddFramework.mockResolvedValueOnce(false);
      const r = await approve({ confirmedEntityData: { project_title: "P" } });
      expect(r.status).toHaveBeenCalledWith(200);
      expect(mockAddFramework).toHaveBeenCalledTimes(2);
    });
  });

  // Answers to questions hidden by the scope answer: validation drops them.
  const HIDDEN_ANSWERS_RUN = {
    ...RUN,
    answers: { ...ANSWERS, scope: "research_only" },
    result: { ...RUN.result, level: "Out of scope", role: null },
  };

  it("scores and copies only the answers to visible questions", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(HIDDEN_ANSWERS_RUN);
    const r = await approve({ confirmedEntityData: { project_title: "P" } });
    expect(r.status).toHaveBeenCalledWith(200);
    const copied = runs.insertClassificationRunQuery.mock.calls[0][0];
    expect(copied.answers).toEqual({ scope: "research_only" });
    expect(copied.result.level).toBe("Out of scope");

    const p = res();
    await ctrl.getSubmissionPreview(req({ params: { id: "9" } }) as any, p);
    expect(p.json.mock.calls[0][0].data.euAiActClassification.answers).toEqual({
      scope: "research_only",
    });
  });

  it("preview flags a change since submission when only the role changed", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue({
      ...RUN,
      result: { ...RUN.result, role: "Provider" },
    });
    const r = res();
    await ctrl.getSubmissionPreview(req({ params: { id: "9" } }) as any, r);
    const panel = r.json.mock.calls[0][0].data.euAiActClassification;
    expect(panel.current.level).toBe("Limited risk");
    expect(panel.changedSinceSubmission).toBe(true);
  });

  it("preview does not flag a change when level and role are the same", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(RUN);
    const r = res();
    await ctrl.getSubmissionPreview(req({ params: { id: "9" } }) as any, r);
    expect(r.json.mock.calls[0][0].data.euAiActClassification.changedSinceSubmission).toBe(false);
  });

  it("treats a run with an unknown questionnaire version as no run", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue({ ...RUN, questionnaireVersion: 99 });
    const r = await approve({
      confirmedEntityData: {
        project_title: "P",
        ai_risk_classification: "high",
        type_of_high_risk_role: "Provider",
      },
    });
    expect(r.status).toHaveBeenCalledWith(200);
    expect(projects.createNewProjectQuery.mock.calls[0][0]).toMatchObject({
      ai_risk_classification: "High risk",
      high_risk_roles: ["Provider"],
    });
    expect(projects.createNewProjectQuery.mock.calls[0][2]).toEqual([]);
    expect(mockBuildFramework).not.toHaveBeenCalled();
    expect(runs.insertClassificationRunQuery).not.toHaveBeenCalled();
    expect(history.recordMultipleFieldChanges).not.toHaveBeenCalled();
  });

  it("keeps the reviewer's role when the computed role is empty", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue({
      ...RUN,
      role: null,
      answers: { scope: "research_only" },
      result: { ...RUN.result, level: "Out of scope", role: null },
    });
    const r = await approve({
      confirmedEntityData: { project_title: "P", type_of_high_risk_role: "Provider" },
    });
    expect(r.status).toHaveBeenCalledWith(200);
    expect(projects.createNewProjectQuery.mock.calls[0][0]).toMatchObject({
      ai_risk_classification: "Out of scope",
      high_risk_roles: ["Provider"],
    });
  });

  it("sets the computed level and role, copies the run and records history", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(RUN);
    const r = await approve({
      confirmedEntityData: { project_title: "P", ai_risk_classification: "minimal" },
    });
    expect(r.status).toHaveBeenCalledWith(200);
    expect(projects.createNewProjectQuery.mock.calls[0][0]).toMatchObject({
      ai_risk_classification: "Limited risk",
      high_risk_roles: ["Deployer"],
    });
    expect(runs.insertClassificationRunQuery.mock.calls[0][0]).toMatchObject({
      useCaseId: 50,
      intakeSubmissionId: null,
      source: "intake",
      reviewerLevel: null,
    });
    expect(history.recordMultipleFieldChanges.mock.calls[0][3]).toEqual([
      {
        fieldName: "AI risk classification",
        oldValue: "-",
        newValue: "Limited risk (from the intake EU AI Act classification)",
      },
    ]);
  });

  it("rejects a changed level without a justification", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(RUN);
    const r = await approve({ euAiActOverride: { level: "High risk", justification: "short" } });
    expect(r.status).toHaveBeenCalledWith(400);
    expect(projects.createNewProjectQuery).not.toHaveBeenCalled();
  });

  it("accepts a changed level with a justification and records it", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(RUN);
    const r = await approve({
      euAiActOverride: { level: "High risk", justification: "Customer-facing hiring tool" },
    });
    expect(r.status).toHaveBeenCalledWith(200);
    expect(projects.createNewProjectQuery.mock.calls[0][0].ai_risk_classification).toBe(
      "High risk",
    );
    expect(runs.insertClassificationRunQuery.mock.calls[0][0]).toMatchObject({
      reviewerLevel: "High risk",
      reviewerJustification: "Customer-facing hiring tool",
      reviewedBy: 7,
    });
    expect(history.recordMultipleFieldChanges.mock.calls[0][3][0].newValue).toBe(
      "High risk (computed Limited risk; changed by reviewer: Customer-facing hiring tool)",
    );
  });

  it.each(["Catastrophic", "GPAI"])("rejects the level %s", async (level) => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(RUN);
    const r = await approve({ euAiActOverride: { level, justification: "A long enough reason" } });
    expect(r.status).toHaveBeenCalledWith(400);
  });

  it("preview returns the current result and flags a change since submission", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue({
      ...RUN,
      result: { ...RUN.result, level: "Minimal risk" },
    });
    const r = res();
    await ctrl.getSubmissionPreview(req({ params: { id: "9" } }) as any, r);
    const panel = r.json.mock.calls[0][0].data.euAiActClassification;
    expect(panel.current.level).toBe("Limited risk");
    expect(panel.changedSinceSubmission).toBe(true);
  });

  it("preview shows no panel for an unknown questionnaire version instead of failing", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue({ ...RUN, questionnaireVersion: 99 });
    const r = res();
    await ctrl.getSubmissionPreview(req({ params: { id: "9" } }) as any, r);
    expect(r.status).toHaveBeenCalledWith(200);
    expect(r.json.mock.calls[0][0].data.euAiActClassification).toBeNull();
  });

  // A stored answer the questionnaire no longer offers: the real scorer would
  // still return a level for it, so validation must reject the run first.
  const STALE_RUN = { ...RUN, answers: { ...ANSWERS, art5_practices: ["removed_practice"] } };

  it("treats a run whose stored answers no longer validate as no run on approval", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(STALE_RUN);
    const r = await approve({
      confirmedEntityData: {
        project_title: "P",
        ai_risk_classification: "high",
        type_of_high_risk_role: "Provider",
      },
    });
    expect(r.status).toHaveBeenCalledWith(200);
    // No scorable run: the reviewer's level stays but no framework is attached.
    expect(projects.createNewProjectQuery.mock.calls[0][2]).toEqual([]);
    expect(mockBuildFramework).not.toHaveBeenCalled();
    expect(projects.createNewProjectQuery.mock.calls[0][0]).toMatchObject({
      ai_risk_classification: "High risk",
      high_risk_roles: ["Provider"],
    });
    expect(runs.insertClassificationRunQuery).not.toHaveBeenCalled();
    expect(history.recordMultipleFieldChanges).not.toHaveBeenCalled();
    expect(fileLogger.warn).toHaveBeenCalledWith(expect.stringContaining(String(RUN.id)));
  });

  it("preview shows no panel when the stored answers no longer validate", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue(STALE_RUN);
    const r = res();
    await ctrl.getSubmissionPreview(req({ params: { id: "9" } }) as any, r);
    expect(r.status).toHaveBeenCalledWith(200);
    expect(r.json.mock.calls[0][0].data.euAiActClassification).toBeNull();
    expect(fileLogger.warn).toHaveBeenCalledWith(expect.stringContaining(String(RUN.id)));
  });

  it("stores and shows the computed role, not the role stored with the run", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue({ ...RUN, role: "Provider" });
    const r = await approve({ confirmedEntityData: { project_title: "P" } });
    expect(r.status).toHaveBeenCalledWith(200);
    expect(runs.insertClassificationRunQuery.mock.calls[0][0].roles).toEqual(["Deployer"]);

    const p = res();
    await ctrl.getSubmissionPreview(req({ params: { id: "9" } }) as any, p);
    expect(p.json.mock.calls[0][0].data.euAiActClassification.role).toBe("Deployer");
  });
});

describe("public form with a resubmission token", () => {
  const load = async (euAiActRiskStepEnabled: boolean, mockRun = true) => {
    intake.getTenantByPublicId.mockResolvedValue({ orgId: 5 });
    intake.getFormByPublicIdQuery.mockResolvedValue({ ...FORM, euAiActRiskStepEnabled });
    intake.getSubmissionByIdQuery.mockResolvedValue({
      id: 9,
      status: "pending",
      data: {},
      submitterEmail: "a@b.co",
    });
    if (mockRun) runs.getLatestRunForSubmissionQuery.mockResolvedValue(RUN);
    const token = sign({ submissionId: 9, formId: 1, email: "a@b.co", timestamp: Date.now() });
    const r = res();
    await ctrl.getPublicFormByPublicId(
      req({ params: { publicId: "abc" }, query: { token } }) as any,
      r,
    );
    expect(r.status).toHaveBeenCalledWith(200);
    return r.json.mock.calls[0][0].data;
  };

  beforeEach(() => jest.clearAllMocks());

  it("returns the previous risk answers when the step is on", async () => {
    const data = await load(true);
    // A run saved with a single-role string comes back as a one-item list.
    expect(data.previousRiskAnswers).toEqual({ ...ANSWERS, role: ["deployer"] });
  });

  it("returns only the answers to visible questions", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue({
      ...RUN,
      answers: { ...ANSWERS, scope: "research_only" },
    });
    const data = await load(true, false);
    expect(data.previousRiskAnswers).toEqual({ scope: "research_only" });
  });

  it("omits previous risk answers from an older questionnaire version", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue({ ...RUN, questionnaireVersion: 1 });
    const data = await load(true, false);
    expect(data.previousRiskAnswers).toBeUndefined();
  });

  it("omits previous risk answers that no longer validate", async () => {
    runs.getLatestRunForSubmissionQuery.mockResolvedValue({
      ...RUN,
      answers: { ...ANSWERS, art5_practices: ["removed_practice"] },
    });
    const data = await load(true, false);
    expect(data.previousRiskAnswers).toBeUndefined();
    expect(data.euAiActRiskStep.questionnaire).not.toBeNull();
  });

  it("does not look up previous risk answers when the step is off", async () => {
    const data = await load(false);
    expect(runs.getLatestRunForSubmissionQuery).not.toHaveBeenCalled();
    expect(data.previousRiskAnswers).toBeUndefined();
    expect(data.euAiActRiskStep).toBeNull();
  });
});

describe("public form logo", () => {
  const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
  const load = async (route: "byId" | "bySlug") => {
    intake.getTenantByPublicId.mockResolvedValue({ orgId: 5 });
    intake.getTenantHashBySlug.mockResolvedValue({ id: 5 });
    intake.getFormByPublicIdQuery.mockResolvedValue(FORM);
    intake.getActivePublicFormQuery.mockResolvedValue(FORM);
    const r = res();
    if (route === "byId") {
      await ctrl.getPublicFormByPublicId(req({ params: { publicId: "abc" }, query: {} }) as any, r);
    } else {
      await ctrl.getPublicForm(
        req({ params: { tenantSlug: "t", formSlug: "f" }, query: {} }) as any,
        r,
      );
    }
    expect(r.status).toHaveBeenCalledWith(200);
    return r.json.mock.calls[0][0].data.organizationLogo;
  };

  beforeEach(() => jest.clearAllMocks());

  it.each(["byId", "bySlug"] as const)("%s: inlines the uploaded image", async (route) => {
    trustCentre.getCompanyLogoQuery.mockResolvedValue({ content: PNG, type: "image/png" });
    expect(await load(route)).toBe(`data:image/png;base64,${PNG.toString("base64")}`);
  });

  it.each(["byId", "bySlug"] as const)(
    "%s: takes the type from the bytes, not the stored type",
    async (route) => {
      const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>");
      trustCentre.getCompanyLogoQuery.mockResolvedValue({ content: svg, type: "text/html" });
      expect(await load(route)).toBe(`data:image/svg+xml;base64,${svg.toString("base64")}`);
    },
  );

  it.each(["byId", "bySlug"] as const)(
    "%s: gives no logo for a file that is not an image, or none uploaded",
    async (route) => {
      trustCentre.getCompanyLogoQuery.mockResolvedValue({
        content: Buffer.from("<html></html>"),
        type: "image/png",
      });
      expect(await load(route)).toBeNull();
      trustCentre.getCompanyLogoQuery.mockResolvedValue(null);
      expect(await load(route)).toBeNull();
    },
  );
});

describe("updating a form's EU AI Act step", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    intake.getIntakeFormByIdQuery.mockResolvedValue({
      id: 1,
      entityType: "use_case",
      euAiActRiskStepEnabled: false,
      schema: { version: "1.0", fields: [] },
    });
  });

  it.each([
    [1, true],
    [0, false],
    [undefined, false],
  ])("stores %p as %p", async (value, expected) => {
    const r = res();
    await ctrl.updateIntakeForm(
      req({ params: { id: "1" }, body: { euAiActRiskStepEnabled: value } }) as any,
      r,
    );
    expect(r.status).toHaveBeenCalledWith(200);
    expect(intake.updateIntakeFormQuery.mock.calls[0][1].euAiActRiskStepEnabled).toBe(expected);
  });
});

describe("a form's live checks toggle", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    intake.getIntakeFormByIdQuery.mockResolvedValue({
      id: 1,
      entityType: "use_case",
      euAiActRiskStepEnabled: false,
      liveChecksEnabled: true,
      schema: { version: "1.0", fields: [] },
    });
  });

  const create = (liveChecksEnabled?: unknown) =>
    ctrl.createIntakeForm(
      req({
        body: {
          name: "F",
          entityType: "use_case",
          schema: { version: "1.0", fields: [] },
          ...(liveChecksEnabled === undefined ? {} : { liveChecksEnabled }),
        },
      }) as any,
      res(),
    );

  it.each([
    [undefined, true],
    [true, true],
    [false, false],
    [0, false],
    ["yes", true],
  ])("creating with %p stores %p", async (value, expected) => {
    await create(value);
    expect(intake.createIntakeFormQuery).toHaveBeenCalledTimes(1);
    expect(intake.createIntakeFormQuery.mock.calls[0][0].liveChecksEnabled).toBe(expected);
  });

  it.each([
    [false, false],
    [1, true],
    [undefined, undefined],
  ])("updating with %p passes %p", async (value, expected) => {
    await ctrl.updateIntakeForm(
      req({ params: { id: "1" }, body: { liveChecksEnabled: value } }) as any,
      res(),
    );
    expect(intake.updateIntakeFormQuery.mock.calls[0][1].liveChecksEnabled).toBe(expected);
  });
});
