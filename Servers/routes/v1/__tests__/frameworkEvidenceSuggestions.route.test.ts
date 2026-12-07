import request from "supertest";
import express from "express";
import { BUILTIN_ROLE_PERMISSIONS } from "../../../config/rolePermissions.config";

// The token decides who and which organization: x-role / x-org stand in for
// its claims; no Authorization header is a 401, as with the real middleware.
jest.mock("../../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: (req: any, res: any, next: any) => {
    if (!req.headers.authorization) return res.status(401).json({ message: "Unauthorized" });
    req.userId = 9;
    req.organizationId = Number(req.headers["x-org"] ?? 42);
    req.role = req.headers["x-role"] ?? "Admin";
    req.t = (key: string) => key;
    next();
  },
}));
// Permissions resolve against the real built-in role matrix, so a route
// guarded by the wrong key fails the role tests.
jest.mock("../../../utils/rolePermissions.utils", () => {
  const roleHasPermission = async (_org: number | null, role: string, key: string) =>
    BUILTIN_ROLE_PERMISSIONS[role]?.has(key as never) ?? false;
  return {
    roleHasPermission,
    requestHasPermission: async (req: any, key: string) =>
      roleHasPermission(req.organizationId ?? null, req.role, key),
  };
});
jest.mock("../../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn(async () => undefined),
  logFailure: jest.fn(async () => undefined),
}));
// Use case access: the projects of organization 42 are 3 (and 4); any other
// organization finds no use case 3.
jest.mock("../../../utils/project.utils", () => {
  const access = jest.fn(async (_projectId: number, _viewer: unknown, org: number) =>
    org === 42 ? "allowed" : "not_found",
  );
  return { getProjectAccessQuery: access, getProjectReadAccessQuery: access };
});
jest.mock("../../../database/db", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../../../utils/llmKey.utils", () => ({
  getLLMKeysWithKeyQuery: jest.fn(async () => [{ id: 1 }]),
}));
jest.mock("../../../utils/frameworkEvidenceSuggestions.utils", () => {
  const actual = jest.requireActual("../../../utils/frameworkEvidenceSuggestions.utils");
  return {
    ...actual,
    // Suggestion 77 belongs to use case 3 of organization 42.
    getProjectOfSuggestionQuery: jest.fn(async (id: number, org: number) =>
      id === 77 && org === 42 ? 3 : null,
    ),
    listSuggestionsQuery: jest.fn(async () => []),
    getRequirementRowsQuery: jest.fn(async () => [{ impl_id: 5 }]),
  };
});
jest.mock("../../../services/frameworkEvidenceSuggestions", () => ({
  getSuggestionStatus: jest.fn(),
  decideSuggestion: jest.fn(),
  requestFrameworkEvidenceSuggestions: jest.fn(async () => true),
}));

import routes from "../frameworkEvidenceSuggestions.route";
import * as service from "../../../services/frameworkEvidenceSuggestions";
import * as utils from "../../../utils/frameworkEvidenceSuggestions.utils";
import { getProjectAccessQuery } from "../../../utils/project.utils";
import { getLLMKeysWithKeyQuery } from "../../../utils/llmKey.utils";

const app = express();
app.use(express.json());
app.use("/api/v1/framework-evidence-suggestions", routes);

const ROUTE = "/api/v1/framework-evidence-suggestions";
const PF = `${ROUTE}/projects/3/frameworks/1`;
const mockedService = service as jest.Mocked<typeof service>;
const mockedUtils = utils as jest.Mocked<typeof utils>;
const access = getProjectAccessQuery as jest.Mock;

const STATUS = {
  supported: true,
  state: "done",
  no_llm_key: false,
  counts: { suggested: 2, accepted: 1, dismissed: 0 },
  unanalyzed_files: 3,
  last_run: null,
};

const auth = (r: request.Test, role = "Admin", org = "42") =>
  r.set("Authorization", "Bearer t").set("x-role", role).set("x-org", org);

describe("/api/v1/framework-evidence-suggestions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    access.mockImplementation(async (_p: number, _v: unknown, org: number) =>
      org === 42 ? "allowed" : "not_found",
    );
    mockedService.getSuggestionStatus.mockResolvedValue(STATUS as any);
    mockedService.decideSuggestion.mockResolvedValue({
      kind: "decided",
      suggestion: { id: 77, status: "accepted", file_id: 11, impl_id: 5 },
      file: {
        id: 11,
        filename: "policy.pdf",
        size: 10,
        type: "application/pdf",
        upload_date: null,
        uploaded_by: 9,
        uploader_name: "Ada",
        uploader_surname: "Lovelace",
      },
      link_created: true,
    });
    (getLLMKeysWithKeyQuery as jest.Mock).mockResolvedValue([{ id: 1 }]);
    mockedUtils.getRequirementRowsQuery.mockResolvedValue([{ impl_id: 5 } as any]);
  });

  it("answers 401 without a token on every route", async () => {
    const calls = [
      request(app).get(`${PF}/status`),
      request(app).get(`${PF}/suggestions`),
      request(app).post(`${PF}/analyze-and-match`),
      request(app).post(`${ROUTE}/77/accept`),
      request(app).post(`${ROUTE}/77/dismiss`),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(401);
    expect(mockedService.getSuggestionStatus).not.toHaveBeenCalled();
    expect(mockedService.decideSuggestion).not.toHaveBeenCalled();
  });

  describe("authorization", () => {
    it("refuses decisions and runs to a role without framework.edit (Auditor)", async () => {
      const calls = [
        auth(request(app).post(`${ROUTE}/77/accept`), "Auditor"),
        auth(request(app).post(`${ROUTE}/77/dismiss`), "Auditor"),
        auth(request(app).post(`${PF}/analyze-and-match`), "Auditor"),
      ];
      for (const res of await Promise.all(calls)) expect(res.status).toBe(403);
      expect(mockedService.decideSuggestion).not.toHaveBeenCalled();
      expect(mockedService.requestFrameworkEvidenceSuggestions).not.toHaveBeenCalled();
    });

    it("lets a reader without framework.edit read the status", async () => {
      const res = await auth(request(app).get(`${PF}/status`), "Auditor");
      expect(res.status).toBe(200);
    });

    it("refuses a caller who cannot see the use case", async () => {
      access.mockResolvedValue("denied");
      const calls = [
        auth(request(app).get(`${PF}/status`)),
        auth(request(app).get(`${PF}/suggestions`)),
        auth(request(app).post(`${PF}/analyze-and-match`)),
        auth(request(app).post(`${ROUTE}/77/accept`)),
        auth(request(app).post(`${ROUTE}/77/dismiss`)),
      ];
      for (const res of await Promise.all(calls)) expect(res.status).toBe(403);
      expect(mockedService.getSuggestionStatus).not.toHaveBeenCalled();
      expect(mockedService.decideSuggestion).not.toHaveBeenCalled();
    });

    it("answers 400 for a malformed id before any lookup", async () => {
      const res = await auth(request(app).post(`${ROUTE}/abc/accept`));
      expect(res.status).toBe(400);
      expect(mockedUtils.getProjectOfSuggestionQuery).not.toHaveBeenCalled();
    });
  });

  describe("tenant isolation", () => {
    it("does not serve another organization's use case", async () => {
      const status = await auth(request(app).get(`${PF}/status`), "Admin", "7");
      const list = await auth(request(app).get(`${PF}/suggestions`), "Admin", "7");
      const run = await auth(request(app).post(`${PF}/analyze-and-match`), "Admin", "7");
      expect(status.status).toBe(404);
      expect(list.status).toBe(404);
      expect(run.status).toBe(404);
      expect(mockedService.getSuggestionStatus).not.toHaveBeenCalled();
      expect(mockedUtils.listSuggestionsQuery).not.toHaveBeenCalled();
      expect(mockedService.requestFrameworkEvidenceSuggestions).not.toHaveBeenCalled();
    });

    it("does not let another organization decide a suggestion", async () => {
      const accept = await auth(request(app).post(`${ROUTE}/77/accept`), "Admin", "7");
      const dismiss = await auth(request(app).post(`${ROUTE}/77/dismiss`), "Admin", "7");
      expect(accept.status).toBe(404);
      expect(dismiss.status).toBe(404);
      expect(mockedUtils.getProjectOfSuggestionQuery).toHaveBeenCalledWith(77, 7);
      expect(mockedService.decideSuggestion).not.toHaveBeenCalled();
    });
  });

  describe("status", () => {
    it("returns the status for the checked use case and the caller", async () => {
      const res = await auth(request(app).get(`${PF}/status`), "Editor");
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual(STATUS);
      expect(mockedService.getSuggestionStatus).toHaveBeenCalledWith(42, 3, 1, {
        userId: 9,
        role: "Editor",
      });
    });
  });

  describe("suggestions", () => {
    it("lists the suggestions awaiting a decision by default", async () => {
      const row = { id: 77, file_name: "policy.pdf", match_score: 82 };
      mockedUtils.listSuggestionsQuery.mockResolvedValue([row as any]);
      const res = await auth(request(app).get(`${PF}/suggestions`));
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([row]);
      expect(mockedUtils.listSuggestionsQuery).toHaveBeenCalledWith(
        expect.objectContaining({ frameworkId: 1 }),
        42,
        3,
        { userId: 9, role: "Admin" },
        { status: "suggested" },
      );
    });

    it("filters by requirement", async () => {
      const res = await auth(
        request(app).get(`${PF}/suggestions?entity_type=subcontrol&impl_id=5&status=accepted`),
      );
      expect(res.status).toBe(200);
      expect(mockedUtils.listSuggestionsQuery).toHaveBeenCalledWith(
        expect.anything(),
        42,
        3,
        expect.anything(),
        { status: "accepted", entityType: "subcontrol", implId: 5 },
      );
    });

    it("refuses an unknown status and a half requirement filter", async () => {
      const badStatus = await auth(request(app).get(`${PF}/suggestions?status=maybe`));
      const half = await auth(request(app).get(`${PF}/suggestions?entity_type=subcontrol`));
      const badImpl = await auth(
        request(app).get(`${PF}/suggestions?entity_type=subcontrol&impl_id=x`),
      );
      expect(badStatus.status).toBe(400);
      expect(half.status).toBe(400);
      expect(badImpl.status).toBe(400);
      expect(mockedUtils.listSuggestionsQuery).not.toHaveBeenCalled();
    });

    it("returns an empty list for a framework that gets no suggestions", async () => {
      // ISO 42001 (id 2) is organizational.
      const res = await auth(request(app).get(`${ROUTE}/projects/3/frameworks/2/suggestions`));
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
      expect(mockedUtils.listSuggestionsQuery).not.toHaveBeenCalled();
    });
  });

  describe("decisions", () => {
    it("accepts as the caller and returns the linked file", async () => {
      const res = await auth(request(app).post(`${ROUTE}/77/accept`), "Editor");
      expect(res.status).toBe(200);
      expect(res.body.data.file.filename).toBe("policy.pdf");
      expect(res.body.data.link_created).toBe(true);
      expect(mockedService.decideSuggestion).toHaveBeenCalledWith({
        suggestionId: 77,
        organizationId: 42,
        viewer: { userId: 9, role: "Editor" },
        decision: "accepted",
      });
    });

    it("dismisses", async () => {
      mockedService.decideSuggestion.mockResolvedValue({
        kind: "decided",
        suggestion: { id: 77, status: "dismissed", file_id: 11, impl_id: 5 },
        file: null,
        link_created: false,
      });
      const res = await auth(request(app).post(`${ROUTE}/77/dismiss`));
      expect(res.status).toBe(200);
      expect(mockedService.decideSuggestion).toHaveBeenCalledWith(
        expect.objectContaining({ decision: "dismissed" }),
      );
    });

    it.each([
      ["not_found", 404],
      ["file_forbidden", 403],
      ["already_decided", 409],
      ["requirement_gone", 409],
      ["pending_approval", 403],
    ])("answers %s with %i", async (kind, code) => {
      mockedService.decideSuggestion.mockResolvedValue({ kind, status: "accepted" } as any);
      const res = await auth(request(app).post(`${ROUTE}/77/accept`));
      expect(res.status).toBe(code);
    });
  });

  describe("analyze and match", () => {
    it("queues the run as the caller and answers 202 with the status", async () => {
      const res = await auth(request(app).post(`${PF}/analyze-and-match`), "Editor");
      expect(res.status).toBe(202);
      expect(res.body.data).toEqual(STATUS);
      expect(mockedService.requestFrameworkEvidenceSuggestions).toHaveBeenCalledWith({
        organizationId: 42,
        projectId: 3,
        frameworkId: 1,
        userId: 9,
        role: "Editor",
        mode: "analyze_and_match",
      });
    });

    it("needs fileManager.contribute as well (Reviewer lacks framework.edit)", async () => {
      const res = await auth(request(app).post(`${PF}/analyze-and-match`), "Reviewer");
      expect(res.status).toBe(403);
    });

    it("refuses without an LLM key", async () => {
      (getLLMKeysWithKeyQuery as jest.Mock).mockResolvedValue([]);
      const res = await auth(request(app).post(`${PF}/analyze-and-match`));
      expect(res.status).toBe(400);
      expect(mockedService.requestFrameworkEvidenceSuggestions).not.toHaveBeenCalled();
    });

    it("answers 404 when the framework is not on the use case", async () => {
      mockedUtils.getRequirementRowsQuery.mockResolvedValue([]);
      const res = await auth(request(app).post(`${PF}/analyze-and-match`));
      expect(res.status).toBe(404);
    });

    it("answers 400 for a framework that gets no suggestions", async () => {
      const res = await auth(
        request(app).post(`${ROUTE}/projects/3/frameworks/2/analyze-and-match`),
      );
      expect(res.status).toBe(400);
    });
  });
});
