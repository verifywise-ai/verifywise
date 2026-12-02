import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request } from "express";

jest.mock("../../utils/nist_ai_rmf.subcategory.utils", () => ({
  getAllNISTAIRMFSubcategoriesBycategoryIdAndtitleQuery: jest.fn(),
  getNISTAIRMFSubcategoryByIdQuery: jest.fn(),
  getNISTAIRMFSubcategoryRisksQuery: jest.fn(),
  updateNISTAIRMFSubcategoryByIdQuery: jest.fn(),
  updateNISTAIRMFSubcategoryStatusByIdQuery: jest.fn(),
  countNISTAIRMFSubcategoriesProgress: jest.fn(),
  countNISTAIRMFSubcategoriesAssignments: jest.fn(),
  countNISTAIRMFSubcategoriesAssignmentsByFunction: jest.fn(),
  countNISTAIRMFSubcategoriesProgressByFunction: jest.fn(),
  getNISTAIRMFSubcategoriesStatusBreakdown: jest.fn(),
  getNISTAIRMFDashboardOverview: jest.fn(),
}));

jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn() },
  logStructured: jest.fn(),
}));

jest.mock("../../utils/logger/dbLogger", () => ({
  logEvent: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn().mockResolvedValue(undefined),
  logFailure: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (data: any) => ({ message: "OK", data }),
    400: (data: any) => ({ message: "Bad Request", data }),
    404: (data: any) => ({ message: "Not Found", data }),
    500: (data: any) => ({ message: "Internal Server Error", data }),
  },
}));

jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req: any, error: any) => (error as Error).message),
}));

jest.mock("../../database/db", () => ({
  sequelize: {
    transaction: jest.fn().mockResolvedValue({
      commit: jest.fn().mockResolvedValue(undefined),
      rollback: jest.fn().mockResolvedValue(undefined),
    }),
    query: jest.fn().mockResolvedValue([]),
  },
}));

jest.mock("../../services/inAppNotification.service", () => ({
  notifyUserAssigned: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../utils/fileUpload.utils", () => ({
  uploadFile: jest.fn(),
}));

jest.mock("../../middleware/projectAccess.middleware", () => ({
  checkedUseCaseId: jest.fn(),
}));

jest.mock("../../utils/frontendUrl.utils", () => ({
  frontendBaseUrl: jest.fn(() => "https://app.example"),
}));

import {
  getAllNISTAIRMFSubcategoriesBycategoryIdAndtitle,
  getNISTAIRMFAssignments,
  getNISTAIRMFAssignmentsByFunction,
  getNISTAIRMFOverview,
  getNISTAIRMFProgress,
  getNISTAIRMFProgressByFunction,
  getNISTAIRMFStatusBreakdown,
  getNISTAIRMFSubcategoryById,
  getNISTAIRMFSubcategoryRisks,
  updateNISTAIRMFSubcategoryById,
  updateNISTAIRMFSubcategoryStatus,
} from "../nist_ai_rmf.subcategory.ctrl";
import {
  countNISTAIRMFSubcategoriesAssignments,
  countNISTAIRMFSubcategoriesAssignmentsByFunction,
  countNISTAIRMFSubcategoriesProgress,
  countNISTAIRMFSubcategoriesProgressByFunction,
  getAllNISTAIRMFSubcategoriesBycategoryIdAndtitleQuery,
  getNISTAIRMFDashboardOverview,
  getNISTAIRMFSubcategoriesStatusBreakdown,
  getNISTAIRMFSubcategoryByIdQuery,
  getNISTAIRMFSubcategoryRisksQuery,
  updateNISTAIRMFSubcategoryByIdQuery,
  updateNISTAIRMFSubcategoryStatusByIdQuery,
} from "../../utils/nist_ai_rmf.subcategory.utils";
import { sequelize } from "../../database/db";

const mockByCategory = getAllNISTAIRMFSubcategoriesBycategoryIdAndtitleQuery as jest.MockedFunction<
  typeof getAllNISTAIRMFSubcategoriesBycategoryIdAndtitleQuery
>;
const mockById = getNISTAIRMFSubcategoryByIdQuery as jest.MockedFunction<
  typeof getNISTAIRMFSubcategoryByIdQuery
>;
const mockRisks = getNISTAIRMFSubcategoryRisksQuery as jest.MockedFunction<
  typeof getNISTAIRMFSubcategoryRisksQuery
>;
const mockProgress = countNISTAIRMFSubcategoriesProgress as jest.MockedFunction<
  typeof countNISTAIRMFSubcategoriesProgress
>;
const mockAssignments = countNISTAIRMFSubcategoriesAssignments as jest.MockedFunction<
  typeof countNISTAIRMFSubcategoriesAssignments
>;
const mockAssignmentsByFunction =
  countNISTAIRMFSubcategoriesAssignmentsByFunction as jest.MockedFunction<
    typeof countNISTAIRMFSubcategoriesAssignmentsByFunction
  >;
const mockProgressByFunction = countNISTAIRMFSubcategoriesProgressByFunction as jest.MockedFunction<
  typeof countNISTAIRMFSubcategoriesProgressByFunction
>;
const mockStatusBreakdown = getNISTAIRMFSubcategoriesStatusBreakdown as jest.MockedFunction<
  typeof getNISTAIRMFSubcategoriesStatusBreakdown
>;
const mockOverview = getNISTAIRMFDashboardOverview as jest.MockedFunction<
  typeof getNISTAIRMFDashboardOverview
>;
const mockUpdateStatus = updateNISTAIRMFSubcategoryStatusByIdQuery as jest.MockedFunction<
  typeof updateNISTAIRMFSubcategoryStatusByIdQuery
>;
const mockUpdateById = updateNISTAIRMFSubcategoryByIdQuery as jest.MockedFunction<
  typeof updateNISTAIRMFSubcategoryByIdQuery
>;
const mockTransaction = sequelize.transaction as unknown as jest.Mock;

async function lastTransaction(): Promise<{ commit: jest.Mock; rollback: jest.Mock }> {
  return mockTransaction.mock.results[0].value;
}

const subcategory = { id: 8, title: "GV-1.1" };
const risk = { id: 3, risk_name: "Bias" };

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
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe("nist_ai_rmf.subcategory.ctrl", () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  describe("getAllNISTAIRMFSubcategoriesBycategoryIdAndtitle", () => {
    it("returns 200 and forwards the category, title, and organizationId", async () => {
      mockByCategory.mockResolvedValue([subcategory] as any);
      const req = createReq({ params: { categoryId: "4", title: "Govern" } });
      const res = createRes();

      await getAllNISTAIRMFSubcategoriesBycategoryIdAndtitle(req, res);

      expect(mockByCategory).toHaveBeenCalledWith(4, "Govern", 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [subcategory] });
    });

    it("returns 404 when the query returns an empty list", async () => {
      mockByCategory.mockResolvedValue([] as any);
      const req = createReq({ params: { categoryId: "4", title: "Govern" } });
      const res = createRes();

      await getAllNISTAIRMFSubcategoriesBycategoryIdAndtitle(req, res);

      expect(mockByCategory).toHaveBeenCalledWith(4, "Govern", 1);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: "Not Found", data: [] });
    });
  });

  describe("getNISTAIRMFSubcategoryById", () => {
    it("returns 200 and forwards the id and organizationId", async () => {
      mockById.mockResolvedValue(subcategory as any);
      const req = createReq({ params: { id: "8" } });
      const res = createRes();

      await getNISTAIRMFSubcategoryById(req, res);

      expect(mockById).toHaveBeenCalledWith(8, 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: subcategory });
    });

    it("returns 404 when the query result is falsy", async () => {
      mockById.mockResolvedValue(null as any);
      const req = createReq({ params: { id: "8" } });
      const res = createRes();

      await getNISTAIRMFSubcategoryById(req, res);

      expect(mockById).toHaveBeenCalledWith(8, 1);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: "Not Found", data: null });
    });
  });

  describe("getNISTAIRMFSubcategoryRisks", () => {
    it("returns 200 with the handler's own message and data shape", async () => {
      mockRisks.mockResolvedValue([risk]);
      const req = createReq({ params: { id: "8" } });
      const res = createRes();

      await getNISTAIRMFSubcategoryRisks(req, res);

      expect(mockRisks).toHaveBeenCalledWith(8, 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "Risks retrieved successfully",
        data: [risk],
      });
    });

    it("returns 500 when the query throws", async () => {
      mockRisks.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "8" } });
      const res = createRes();

      await getNISTAIRMFSubcategoryRisks(req, res);

      expect(mockRisks).toHaveBeenCalledWith(8, 1);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("getNISTAIRMFProgress", () => {
    const progress = { totalSubcategories: 10, doneSubcategories: 4 };

    it("returns 200 and forwards organizationId", async () => {
      mockProgress.mockResolvedValue(progress);
      const req = createReq();
      const res = createRes();

      await getNISTAIRMFProgress(req, res);

      expect(mockProgress).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: progress });
    });

    it("returns 500 when the count throws", async () => {
      mockProgress.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();

      await getNISTAIRMFProgress(req, res);

      expect(mockProgress).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("getNISTAIRMFAssignments", () => {
    const assignments = { totalSubcategories: 10, assignedSubcategories: 6 };

    it("returns 200 and forwards organizationId", async () => {
      mockAssignments.mockResolvedValue(assignments);
      const req = createReq();
      const res = createRes();

      await getNISTAIRMFAssignments(req, res);

      expect(mockAssignments).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: assignments });
    });

    it("returns 500 when the count throws", async () => {
      mockAssignments.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();

      await getNISTAIRMFAssignments(req, res);

      expect(mockAssignments).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("getNISTAIRMFAssignmentsByFunction", () => {
    const byFunction = {
      govern: { total: 4, assigned: 2 },
      map: { total: 3, assigned: 1 },
      measure: { total: 2, assigned: 0 },
      manage: { total: 1, assigned: 1 },
    };

    it("returns 200 and forwards organizationId", async () => {
      mockAssignmentsByFunction.mockResolvedValue(byFunction);
      const req = createReq();
      const res = createRes();

      await getNISTAIRMFAssignmentsByFunction(req, res);

      expect(mockAssignmentsByFunction).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: byFunction });
    });

    it("returns 500 when the count throws", async () => {
      mockAssignmentsByFunction.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();

      await getNISTAIRMFAssignmentsByFunction(req, res);

      expect(mockAssignmentsByFunction).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("getNISTAIRMFProgressByFunction", () => {
    const progress = {
      govern: { total: 4, done: 1 },
      map: { total: 3, done: 2 },
      measure: { total: 2, done: 0 },
      manage: { total: 1, done: 1 },
    };

    it("returns 200 and forwards organizationId", async () => {
      mockProgressByFunction.mockResolvedValue(progress);
      const req = createReq();
      const res = createRes();

      await getNISTAIRMFProgressByFunction(req, res);

      expect(mockProgressByFunction).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: progress });
    });

    it("returns 500 when the count throws", async () => {
      mockProgressByFunction.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();

      await getNISTAIRMFProgressByFunction(req, res);

      expect(mockProgressByFunction).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("getNISTAIRMFStatusBreakdown", () => {
    const breakdown = {
      notStarted: 2,
      draft: 1,
      inProgress: 3,
      awaitingReview: 0,
      awaitingApproval: 1,
      implemented: 2,
      needsRework: 0,
    };

    it("returns 200 and forwards organizationId", async () => {
      mockStatusBreakdown.mockResolvedValue(breakdown);
      const req = createReq();
      const res = createRes();

      await getNISTAIRMFStatusBreakdown(req, res);

      expect(mockStatusBreakdown).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: breakdown });
    });

    it("returns 500 when the query throws", async () => {
      mockStatusBreakdown.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();

      await getNISTAIRMFStatusBreakdown(req, res);

      expect(mockStatusBreakdown).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("getNISTAIRMFOverview", () => {
    const overview = { functions: [{ function: "GOVERN", categories: [] }] };

    it("returns 200 and forwards organizationId", async () => {
      mockOverview.mockResolvedValue(overview as any);
      const req = createReq();
      const res = createRes();

      await getNISTAIRMFOverview(req, res);

      expect(mockOverview).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: overview });
    });

    it("returns 500 when the query throws", async () => {
      mockOverview.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();

      await getNISTAIRMFOverview(req, res);

      expect(mockOverview).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("updateNISTAIRMFSubcategoryStatus", () => {
    const updated = { id: 8, status: "Implemented" };

    it("returns 200 and commits", async () => {
      mockUpdateStatus.mockResolvedValue(updated as any);
      const req = createReq({ params: { id: "8" }, body: { status: "Implemented" } });
      const res = createRes();

      await updateNISTAIRMFSubcategoryStatus(req, res);

      const tx = await lastTransaction();
      expect(mockUpdateStatus).toHaveBeenCalledWith(8, "Implemented", 1, tx);
      expect(tx.commit).toHaveBeenCalled();
      expect(tx.rollback).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: updated });
    });

    it("returns 400 and rolls back before the query when status is missing", async () => {
      const req = createReq({ params: { id: "8" }, body: {} });
      const res = createRes();

      await updateNISTAIRMFSubcategoryStatus(req, res);

      const tx = await lastTransaction();
      expect(mockUpdateStatus).not.toHaveBeenCalled();
      expect(tx.rollback).toHaveBeenCalled();
      expect(tx.commit).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Status is required",
      });
    });

    it("returns 400 and rolls back when the query reports an invalid status", async () => {
      mockUpdateStatus.mockRejectedValue(new Error("Invalid status value: Banana"));
      const req = createReq({ params: { id: "8" }, body: { status: "Banana" } });
      const res = createRes();

      await updateNISTAIRMFSubcategoryStatus(req, res);

      const tx = await lastTransaction();
      expect(mockUpdateStatus).toHaveBeenCalledWith(8, "Banana", 1, tx);
      expect(tx.rollback).toHaveBeenCalled();
      expect(tx.commit).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid status value: Banana",
      });
    });

    it("returns 500 and rolls back when the query throws", async () => {
      mockUpdateStatus.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "8" }, body: { status: "Implemented" } });
      const res = createRes();

      await updateNISTAIRMFSubcategoryStatus(req, res);

      const tx = await lastTransaction();
      expect(tx.rollback).toHaveBeenCalled();
      expect(tx.commit).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("updateNISTAIRMFSubcategoryById", () => {
    const body = { implementation_description: "Updated notes" };
    const updated = { id: 8, implementation_description: "Updated notes" };

    it("returns 200, commits, and forwards organizationId when there are no files", async () => {
      mockUpdateById.mockResolvedValue(updated as any);
      const req = createReq({ params: { id: "8" }, body });
      const res = createRes();

      await updateNISTAIRMFSubcategoryById(req, res);

      const tx = await lastTransaction();
      expect(mockUpdateById).toHaveBeenCalledWith(
        8,
        { ...body, risksDelete: undefined, risksMitigated: undefined },
        [],
        [],
        1,
        tx,
      );
      expect(tx.commit).toHaveBeenCalled();
      expect(tx.rollback).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: updated });
    });

    it("returns 500 and rolls back when the update query throws", async () => {
      mockUpdateById.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "8" }, body });
      const res = createRes();

      await updateNISTAIRMFSubcategoryById(req, res);

      const tx = await lastTransaction();
      expect(tx.rollback).toHaveBeenCalled();
      expect(tx.commit).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });
});
