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
  getNISTAIRMFSubcategoryById,
  getNISTAIRMFSubcategoryRisks,
} from "../nist_ai_rmf.subcategory.ctrl";
import {
  getAllNISTAIRMFSubcategoriesBycategoryIdAndtitleQuery,
  getNISTAIRMFSubcategoryByIdQuery,
  getNISTAIRMFSubcategoryRisksQuery,
} from "../../utils/nist_ai_rmf.subcategory.utils";

const mockByCategory = getAllNISTAIRMFSubcategoriesBycategoryIdAndtitleQuery as jest.MockedFunction<
  typeof getAllNISTAIRMFSubcategoriesBycategoryIdAndtitleQuery
>;
const mockById = getNISTAIRMFSubcategoryByIdQuery as jest.MockedFunction<
  typeof getNISTAIRMFSubcategoryByIdQuery
>;
const mockRisks = getNISTAIRMFSubcategoryRisksQuery as jest.MockedFunction<
  typeof getNISTAIRMFSubcategoryRisksQuery
>;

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
});
