import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request, Response } from "express";

jest.mock("../../utils/risk.utils", () => ({
  getAllRisksQuery: jest.fn(),
  getRiskByIdQuery: jest.fn(),
  getRisksByFrameworkQuery: jest.fn(),
  getRisksByProjectQuery: jest.fn(),
  updateRiskByIdQuery: jest.fn(),
  setRisksFieldInBulkQuery: jest.fn(async () => []),
  archiveRiskQuery: jest.fn(),
  archiveRisksInBulkQuery: jest.fn(async () => []),
  recordRiskSnapshots: jest.fn(),
  assertRiskReferencesInOrganization: jest.fn(),
  getActiveRisksByIdsQuery: jest.fn(),
  getProjectTitlesByRiskIdsQuery: jest.fn().mockResolvedValue(new Map()),
  sameRiskCategories: jest.fn().mockReturnValue(false),
  PROJECT_RISK_CATEGORIES_SET: new Set(["financial", "operational", "strategic", "compliance"]),
  enqueueBulkRiskAutomation: jest.fn(),
}));
jest.mock("../../domain.layer/models/risks/risk.model", () => ({
  RiskModel: jest.fn(),
}));
jest.mock("../../database/db", () => ({
  sequelize: {
    transaction: jest.fn().mockResolvedValue({ commit: jest.fn(), rollback: jest.fn() }),
    query: jest.fn().mockResolvedValue([[]]),
  },
}));
jest.mock("../../domain.layer/exceptions/custom.exception", () => ({
  ValidationException: class ValidationException extends Error {},
  BusinessLogicException: class BusinessLogicException extends Error {},
  ForbiddenException: class ForbiddenException extends Error {},
}));
jest.mock("../../utils/bulkAction.utils", () => ({
  parseBulkIds: jest.fn((ids: number[]) => ids),
  assertOrgOwnsIds: jest.fn().mockResolvedValue(undefined),
  withBulkTransaction: jest.fn().mockImplementation(async (_opts: any, fn: any) => {
    const transaction = { commit: jest.fn(), rollback: jest.fn(), afterCommit: jest.fn() };
    return fn(transaction);
  }),
}));
jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn() },
  logStructured: jest.fn(),
}));
jest.mock("../../utils/logger/dbLogger", () => ({
  logEvent: jest.fn<any>().mockResolvedValue(undefined),
}));
jest.mock("../../utils/projectRiskChangeHistory.utils", () => ({
  recordMultipleFieldChanges: jest.fn().mockResolvedValue(undefined),
  trackProjectRiskChanges: jest.fn().mockResolvedValue([]),
  recordProjectRiskDeletion: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../services/inAppNotification.service", () => ({
  notifyUserAssigned: jest.fn().mockResolvedValue(undefined),
  notifyUserAssignedMany: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../utils/quantitativeRisk.utils", () => ({
  computeDerivedFields: jest.fn().mockReturnValue({}),
  recordPortfolioSnapshot: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../utils/validations/quantitativeRiskValidation.utils", () => ({
  validateQuantitativeRiskFields: jest.fn().mockReturnValue([]),
}));
jest.mock("../../services/risk.service", () => ({
  // Only creation is stubbed. updateRiskService stays real so the update tests
  // keep covering its steps through the mocked risk.utils below.
  ...jest.requireActual("../../services/risk.service"),
  createRiskService: jest.fn(),
}));
jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (d: any) => ({ message: "OK", data: d }),
    201: (d: any) => ({ message: "Created", data: d }),
    202: (d: any) => ({ message: "Accepted", data: d }),
    204: (d: any) => ({ message: "No Content", data: d }),
    400: (d: any) => ({ message: "Bad Request", data: d }),
    403: (d: any) => ({ message: "Forbidden", data: d }),
    404: (d: any) => ({ message: "Not Found", data: d }),
    500: (d: any) => ({ message: "Internal Server Error", data: d }),
    503: (d: any) => ({ message: "Service Unavailable", data: d }),
  },
}));
jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_, err) => (err as Error).message),
}));

import {
  getAllRisks,
  getRisksByProject,
  getRisksByFramework,
  getRiskById,
  createRisk,
  updateRiskById,
  deleteRiskById,
  bulkUpdateProjectRisks,
} from "../risks.ctrl";
import {
  getAllRisksQuery,
  getRiskByIdQuery,
  getRisksByFrameworkQuery,
  getRisksByProjectQuery,
  updateRiskByIdQuery,
  archiveRiskQuery,
} from "../../utils/risk.utils";
import { createRiskService } from "../../services/risk.service";
import {
  ValidationException,
  ForbiddenException,
} from "../../domain.layer/exceptions/custom.exception";
import { buildRisk, buildManyRisk } from "../../tests/factories/risk.factory";

const mockGetAll = getAllRisksQuery as jest.MockedFunction<typeof getAllRisksQuery>;
const mockGetById = getRiskByIdQuery as jest.MockedFunction<typeof getRiskByIdQuery>;
const mockGetByFramework = getRisksByFrameworkQuery as jest.MockedFunction<
  typeof getRisksByFrameworkQuery
>;
const mockGetByProject = getRisksByProjectQuery as jest.MockedFunction<
  typeof getRisksByProjectQuery
>;
const mockUpdate = updateRiskByIdQuery as jest.MockedFunction<typeof updateRiskByIdQuery>;
const mockDelete = archiveRiskQuery as jest.MockedFunction<typeof archiveRiskQuery>;
const mockCreateService = createRiskService as jest.MockedFunction<typeof createRiskService>;
function createReq(overrides?: Partial<Request>): any {
  return {
    userId: 1,
    organizationId: 1,
    role: "Admin",
    t: (k: string) => k,
    body: {},
    params: {},
    query: {},
    ...overrides,
  };
}
function createRes(): any {
  const res: any = {};
  res.status = jest.fn<any>().mockReturnValue(res);
  res.json = jest.fn<any>().mockReturnValue(res);
  return res;
}

describe("risks.ctrl", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });
  afterEach(() => jest.restoreAllMocks());

  describe("getAllRisks", () => {
    it("should return 200 with risks when data exists", async () => {
      const data = buildManyRisk(1);
      mockGetAll.mockResolvedValue(data as any);
      const req = createReq();
      const res = createRes();
      await getAllRisks(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data }));
    });
    it("passes the viewer so the query can scope a non-Admin", async () => {
      mockGetAll.mockResolvedValue([] as any);
      const req = createReq({ role: "Editor", userId: 7 });
      await getAllRisks(req, createRes());
      expect(mockGetAll).toHaveBeenCalledWith(1, "active", { userId: 7, role: "Editor" });
    });
    it("passes the Admin viewer unchanged", async () => {
      mockGetAll.mockResolvedValue([] as any);
      await getAllRisks(createReq(), createRes());
      expect(mockGetAll).toHaveBeenCalledWith(1, "active", { userId: 1, role: "Admin" });
    });
    it("should return 204 when no risks exist", async () => {
      mockGetAll.mockResolvedValue(null as any);
      const req = createReq();
      const res = createRes();
      await getAllRisks(req, res);
      expect(res.status).toHaveBeenCalledWith(204);
    });
    it("should return 500 on error", async () => {
      mockGetAll.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();
      await getAllRisks(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getRisksByProject", () => {
    it("should return 200 with empty array for non-numeric projectId", async () => {
      const req = createReq({ params: { id: "plugin-1" } });
      const res = createRes();
      await getRisksByProject(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: [] }));
    });
    it("should return 200 with risks when data exists", async () => {
      const data = buildManyRisk(1);
      mockGetByProject.mockResolvedValue(data as any);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getRisksByProject(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
    });
    it("should return 204 when no risks exist", async () => {
      mockGetByProject.mockResolvedValue(null as any);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getRisksByProject(req, res);
      expect(res.status).toHaveBeenCalledWith(204);
    });
    it("should return 500 on error", async () => {
      mockGetByProject.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getRisksByProject(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getRisksByFramework", () => {
    it("passes the viewer to the framework and project queries", async () => {
      mockGetByFramework.mockResolvedValue([] as any);
      mockGetByProject.mockResolvedValue([] as any);
      const req = createReq({ params: { id: "3" }, role: "Reviewer", userId: 9 });
      await getRisksByFramework(req, createRes());
      await getRisksByProject(req, createRes());
      expect(mockGetByFramework).toHaveBeenCalledWith(3, 1, "active", {
        userId: 9,
        role: "Reviewer",
      });
      expect(mockGetByProject).toHaveBeenCalledWith(3, 1, "active", {
        userId: 9,
        role: "Reviewer",
      });
    });
    it("should return 200 with risks when data exists", async () => {
      const data = buildManyRisk(1);
      mockGetByFramework.mockResolvedValue(data as any);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getRisksByFramework(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
    });
    it("should return 204 when no risks exist", async () => {
      mockGetByFramework.mockResolvedValue(null as any);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getRisksByFramework(req, res);
      expect(res.status).toHaveBeenCalledWith(204);
    });
    it("should return 500 on error", async () => {
      mockGetByFramework.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getRisksByFramework(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getRiskById", () => {
    it("should return 200 when risk is found", async () => {
      const risk = buildRisk();
      mockGetById.mockResolvedValue(risk as any);
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getRiskById(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: risk }));
    });
    it("answers a risk the viewer cannot see like a missing one", async () => {
      // getRiskByIdQuery answers a hidden risk with null, as a missing one.
      mockGetById.mockResolvedValue(null as any);
      const req = createReq({ params: { id: "1" }, role: "Auditor", userId: 7 });
      const res = createRes();
      await getRiskById(req, res);
      expect(mockGetById).toHaveBeenCalledWith(1, 1, { userId: 7, role: "Auditor" });
      expect(res.status).toHaveBeenCalledWith(204);
    });
    it("returns a visible risk to a non-Admin", async () => {
      const risk = buildRisk();
      mockGetById.mockResolvedValue(risk as any);
      const res = createRes();
      await getRiskById(createReq({ params: { id: "1" }, role: "Editor" }), res);
      expect(res.status).toHaveBeenCalledWith(200);
    });
    it("should return 204 when risk is not found", async () => {
      mockGetById.mockResolvedValue(null as any);
      const req = createReq({ params: { id: "99" } });
      const res = createRes();
      await getRiskById(req, res);
      expect(res.status).toHaveBeenCalledWith(204);
    });
    it("should return 500 on error", async () => {
      mockGetById.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await getRiskById(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("createRisk", () => {
    it("should return 201 when risk is created successfully", async () => {
      const risk = { ...buildRisk(), risk_owner: null, ale_estimate: null };
      mockCreateService.mockResolvedValue(risk as any);
      const req = createReq({ body: { risk_name: "R1", projects: [], frameworks: [] } });
      const res = createRes();
      await createRisk(req, res);
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: risk }));
    });
    it("should return the full created risk entity including server-computed fields", async () => {
      const risk = {
        ...buildRisk(),
        risk_owner: 3,
        risk_category: ["operational"],
        likelihood: "Rare",
        severity: "Minor",
        risk_level_autocalculated: "Low risk",
        current_risk_level: "Low risk",
        mitigation_status: "Not Started",
        ale_estimate: null,
        created_at: "2026-08-14T00:00:00.000Z",
        updated_at: "2026-08-14T00:00:00.000Z",
      };
      mockCreateService.mockResolvedValue(risk as any);
      const req = createReq({ body: { risk_name: "R1", projects: [], frameworks: [] } });
      const res = createRes();
      await createRisk(req, res);
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        message: "Created",
        data: expect.objectContaining({
          id: 1,
          risk_name: "R1",
          risk_level_autocalculated: "Low risk",
          created_at: "2026-08-14T00:00:00.000Z",
        }),
      });
    });
    it("should return 400 when creation returns null", async () => {
      mockCreateService.mockResolvedValue(null as any);
      const req = createReq({ body: { risk_name: "R1" } });
      const res = createRes();
      await createRisk(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });
    it("should return 500 on unexpected error", async () => {
      mockCreateService.mockRejectedValue(new Error("boom"));
      const req = createReq({ body: { risk_name: "R1" } });
      const res = createRes();
      await createRisk(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("updateRiskById", () => {
    it("should return 404 when risk is not found", async () => {
      mockGetById.mockResolvedValue(null as any);
      const req = createReq({ params: { id: "99" }, body: { risk_name: "R2" } });
      const res = createRes();
      await updateRiskById(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });
    it("answers a risk the viewer cannot see like a missing one (404, nothing written)", async () => {
      mockGetById.mockResolvedValue(null as any);
      const req = createReq({
        params: { id: "1" },
        body: { risk_name: "R2" },
        role: "Editor",
        userId: 7,
      });
      const res = createRes();
      await updateRiskById(req, res);
      expect(mockGetById).toHaveBeenCalledWith(1, 1, { userId: 7, role: "Editor" });
      expect(mockUpdate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: "Project risk not found" }),
      );
    });
    it("passes the viewer to the service, so linking is checked", async () => {
      mockGetById.mockResolvedValue({ ...buildRisk(), risk_owner: null } as any);
      mockUpdate.mockResolvedValue({ ...buildRisk(), risk_owner: null } as any);
      const req = createReq({
        params: { id: "1" },
        body: { projects: [3] },
        role: "Editor",
        userId: 7,
      });
      await updateRiskById(req, createRes());
      expect(mockUpdate.mock.calls[0][4]).toEqual(
        expect.objectContaining({ viewer: { userId: 7, role: "Editor" } }),
      );
    });
    it("answers a link to an inaccessible use case with the 400 a foreign one gets", async () => {
      mockGetById.mockResolvedValue({ ...buildRisk(), risk_owner: null } as any);
      mockUpdate.mockRejectedValue(
        new ValidationException("Linked use cases must belong to this organization"),
      );
      const res = createRes();
      await updateRiskById(
        createReq({ params: { id: "1" }, body: { projects: [9] }, role: "Editor" }),
        res,
      );
      expect(res.status).toHaveBeenCalledWith(400);
    });
    it("should return 200 when risk is updated", async () => {
      const existing = { ...buildRisk(), risk_owner: null, event_frequency_min: null };
      const updated = { ...buildRisk({ risk_name: "R2" }), risk_owner: null };
      mockGetById.mockResolvedValue(existing as any);
      mockUpdate.mockResolvedValue(updated as any);
      const req = createReq({ params: { id: "1" }, body: { risk_name: "R2" } });
      const res = createRes();
      await updateRiskById(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: updated }));
    });
    it("should return the full updated risk entity including server-computed fields", async () => {
      const existing = { ...buildRisk(), risk_owner: null, event_frequency_min: null };
      const updated = {
        ...buildRisk({ risk_name: "R2" }),
        risk_owner: 3,
        risk_category: ["financial"],
        likelihood: "Possible",
        severity: "Major",
        risk_level_autocalculated: "High risk",
        current_risk_level: "High risk",
        mitigation_status: "In Progress",
        ale_estimate: 12500,
        roi_percentage: 42,
        created_at: "2026-08-01T00:00:00.000Z",
        updated_at: "2026-08-14T00:00:00.000Z",
      };
      mockGetById.mockResolvedValue(existing as any);
      mockUpdate.mockResolvedValue(updated as any);
      const req = createReq({ params: { id: "1" }, body: { risk_name: "R2" } });
      const res = createRes();
      await updateRiskById(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: expect.objectContaining({
          id: 1,
          risk_name: "R2",
          risk_level_autocalculated: "High risk",
          ale_estimate: 12500,
          roi_percentage: 42,
          updated_at: "2026-08-14T00:00:00.000Z",
        }),
      });
    });
    it.each([
      ["likelihood", { likelihood: null }],
      ["severity", { severity: "" }],
    ])("clears the inherent level when %s is explicitly cleared", async (_n, body) => {
      const existing = { ...buildRisk(), risk_owner: null, event_frequency_min: null };
      mockGetById.mockResolvedValue(existing as any);
      mockUpdate.mockResolvedValue(existing as any);
      const res = createRes();
      await updateRiskById(createReq({ params: { id: "1" }, body }), res);
      expect(mockUpdate.mock.calls[mockUpdate.mock.calls.length - 1][1]).toHaveProperty(
        "risk_level_autocalculated",
        null,
      );
    });
    it("clears the residual level when a residual input is explicitly cleared", async () => {
      const existing = { ...buildRisk(), risk_owner: null, event_frequency_min: null };
      mockGetById.mockResolvedValue(existing as any);
      mockUpdate.mockResolvedValue(existing as any);
      const res = createRes();
      await updateRiskById(
        createReq({ params: { id: "1" }, body: { likelihood_mitigation: null } }),
        res,
      );
      expect(mockUpdate.mock.calls[mockUpdate.mock.calls.length - 1][1]).toHaveProperty(
        "final_risk_level",
        null,
      );
    });
    it("does not write a level for an unrecognised non-null label", async () => {
      const existing = {
        ...buildRisk(),
        severity: "Major",
        risk_owner: null,
        event_frequency_min: null,
      };
      mockGetById.mockResolvedValue(existing as any);
      mockUpdate.mockResolvedValue(existing as any);
      const res = createRes();
      await updateRiskById(
        createReq({ params: { id: "1" }, body: { likelihood: "Sometimes" } }),
        res,
      );
      const sent = mockUpdate.mock.calls[mockUpdate.mock.calls.length - 1][1];
      expect(sent).not.toHaveProperty("risk_level_autocalculated");
    });
    it("should return 500 on error", async () => {
      mockGetById.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" }, body: { risk_name: "R2" } });
      const res = createRes();
      await updateRiskById(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("deleteRiskById", () => {
    it("should archive through the shared path and return 200 with data true", async () => {
      // archiveRiskQuery returns the archived row; the legacy response stays `true`.
      mockDelete.mockResolvedValue({ id: 1, risk_name: "Archived risk", is_deleted: true });
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await deleteRiskById(req, res);
      // userId 1 from createReq, so the shared path records the deletion.
      expect(mockDelete).toHaveBeenCalledWith(1, 1, 1, expect.anything(), {
        viewer: { userId: 1, role: "Admin" },
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: true }));
    });
    it("should return 404 when risk is not found", async () => {
      mockDelete.mockResolvedValue(false);
      const req = createReq({ params: { id: "99" } });
      const res = createRes();
      await deleteRiskById(req, res);
      expect(res.status).toHaveBeenCalledWith(404);
    });
    it("answers a risk the viewer cannot see like a missing one (404, not archived)", async () => {
      // The archive matches no row for a hidden risk, as for a missing one.
      mockDelete.mockResolvedValue(null);
      const res = createRes();
      await deleteRiskById(createReq({ params: { id: "1" }, role: "Editor", userId: 7 }), res);
      expect(mockDelete).toHaveBeenCalledWith(1, 1, 7, expect.anything(), {
        viewer: { userId: 7, role: "Editor" },
      });
      expect(res.status).toHaveBeenCalledWith(404);
    });
    it("should return 500 on error", async () => {
      mockDelete.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "1" } });
      const res = createRes();
      await deleteRiskById(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("bulkUpdateProjectRisks", () => {
    it("should return 200 for set_owner action", async () => {
      const { getActiveRisksByIdsQuery } = require("../../utils/risk.utils");
      (getActiveRisksByIdsQuery as jest.Mock<any>).mockResolvedValue([
        buildRisk({ id: 1 }),
        buildRisk({ id: 2 }),
      ]);
      const { setRisksFieldInBulkQuery } = require("../../utils/risk.utils");
      (setRisksFieldInBulkQuery as jest.Mock<any>).mockImplementation(async (ids: number[]) =>
        ids.map((id) => buildRisk({ id, risk_owner: 3 })),
      );
      const req = createReq({ body: { ids: [1, 2], action: "set_owner", ownerId: 3 } });
      const res = createRes();
      await bulkUpdateProjectRisks(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: { updated: 2, changed: 2, action: "set_owner" } }),
      );
      // One write for both risks, not one updateRiskByIdQuery each.
      expect(setRisksFieldInBulkQuery).toHaveBeenCalledTimes(1);
      expect((setRisksFieldInBulkQuery as jest.Mock<any>).mock.calls[0].slice(0, 3)).toEqual([
        [1, 2],
        { risk_owner: 3 },
        1,
      ]);
      expect(mockUpdate).not.toHaveBeenCalled();
    });
    it("should return 200 for archive action", async () => {
      const { archiveRisksInBulkQuery } = require("../../utils/risk.utils");
      (archiveRisksInBulkQuery as jest.Mock<any>).mockResolvedValue([buildRisk({ id: 1 })]);
      const req = createReq({ body: { ids: [1], action: "archive" } });
      const res = createRes();
      await bulkUpdateProjectRisks(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ data: { updated: 1, changed: 1, action: "archive" } }),
      );
    });
    it("counts risks the user cannot see as ids that are not theirs (same 403 as unknown ids)", async () => {
      const { assertOrgOwnsIds } = require("../../utils/bulkAction.utils");
      await bulkUpdateProjectRisks(
        createReq({ body: { ids: [1], action: "archive" }, role: "Editor", userId: 7 }),
        createRes(),
      );
      const arg = (assertOrgOwnsIds as jest.Mock<any>).mock.calls.at(-1)[0];
      expect(arg.extra.sql).toContain("risks.risk_owner = :visibilityUserId");
      expect(arg.extra.replacements).toEqual({ visibilityUserId: 7 });
    });
    it("adds no visibility filter for an Admin", async () => {
      const { assertOrgOwnsIds } = require("../../utils/bulkAction.utils");
      await bulkUpdateProjectRisks(
        createReq({ body: { ids: [1], action: "archive" } }),
        createRes(),
      );
      expect((assertOrgOwnsIds as jest.Mock<any>).mock.calls.at(-1)[0].extra.sql).toBe("");
    });
    it("should return 400 for invalid action", async () => {
      const req = createReq({ body: { ids: [1], action: "invalid" } });
      const res = createRes();
      await bulkUpdateProjectRisks(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });
    it("should return 400 for invalid ownerId", async () => {
      const req = createReq({ body: { ids: [1], action: "set_owner", ownerId: -1 } });
      const res = createRes();
      await bulkUpdateProjectRisks(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
    });
    it("should return 403 on ForbiddenException", async () => {
      const { assertOrgOwnsIds } = require("../../utils/bulkAction.utils");
      (assertOrgOwnsIds as jest.Mock).mockRejectedValueOnce(new ForbiddenException("denied"));
      const req = createReq({ body: { ids: [1], action: "archive" } });
      const res = createRes();
      await bulkUpdateProjectRisks(req, res);
      expect(res.status).toHaveBeenCalledWith(403);
    });
    it("should return 500 on unexpected error", async () => {
      const { parseBulkIds } = require("../../utils/bulkAction.utils");
      (parseBulkIds as jest.Mock).mockImplementationOnce(() => {
        throw new Error("boom");
      });
      const req = createReq({ body: { ids: [1], action: "archive" } });
      const res = createRes();
      await bulkUpdateProjectRisks(req, res);
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });
});
