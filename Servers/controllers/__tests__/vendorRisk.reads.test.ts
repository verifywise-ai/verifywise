import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request } from "express";

jest.mock("../../database/db", () => ({
  sequelize: {
    query: jest.fn().mockResolvedValue([]),
    transaction: jest.fn().mockResolvedValue({ commit: jest.fn(), rollback: jest.fn() }),
  },
}));

jest.mock("../../utils/vendorRisk.utils", () => ({
  getAllVendorRisksAllProjectsQuery: jest.fn(),
  getVendorRiskByIdQuery: jest.fn(),
  getVendorRisksByProjectIdQuery: jest.fn(),
  getVendorRisksByVendorIdQuery: jest.fn(),
  getVendorRisksByFrameworkIdQuery: jest.fn(),
  restoreVendorRiskByIdQuery: jest.fn(),
}));

jest.mock("../../services/vendorRisk.service", () => ({
  deleteVendorRisk: jest.fn(),
}));

jest.mock("../../services/automations/automationProducer", () => ({
  enqueueVendorRiskLinkRecompute: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn().mockResolvedValue(undefined),
  logFailure: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn() },
  logStructured: jest.fn(),
}));

jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (data: any) => ({ message: "OK", data }),
    204: (data: any) => ({ message: "No Content", data }),
    400: (data: any) => ({ message: "Bad Request", data }),
    404: (data: any) => ({ message: "Not Found", data }),
    500: (data: any) => ({ message: "Internal Server Error", data }),
  },
}));

jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req: any, error: any) => (error as Error).message),
}));

import {
  getAllVendorRisks,
  getAllVendorRisksAllProjects,
  getAllVendorRisksByVendorId,
  getVendorRiskById,
  getVendorRiskByIdIncludingDeleted,
  getVendorRisksByFrameworkId,
} from "../vendorRisk.ctrl";
import {
  getAllVendorRisksAllProjectsQuery,
  getVendorRiskByIdQuery,
  getVendorRisksByFrameworkIdQuery,
  getVendorRisksByProjectIdQuery,
  getVendorRisksByVendorIdQuery,
} from "../../utils/vendorRisk.utils";

const mockAllProjects = getAllVendorRisksAllProjectsQuery as jest.MockedFunction<
  typeof getAllVendorRisksAllProjectsQuery
>;
const mockByProject = getVendorRisksByProjectIdQuery as jest.MockedFunction<
  typeof getVendorRisksByProjectIdQuery
>;
const mockByVendor = getVendorRisksByVendorIdQuery as jest.MockedFunction<
  typeof getVendorRisksByVendorIdQuery
>;
const mockById = getVendorRiskByIdQuery as jest.MockedFunction<typeof getVendorRiskByIdQuery>;
const mockByFramework = getVendorRisksByFrameworkIdQuery as jest.MockedFunction<
  typeof getVendorRisksByFrameworkIdQuery
>;

const risks = [{ id: 7, risk_name: "Data residency" }];
const INVALID_FILTER = "Filter must be active, deleted or all";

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

describe("vendorRisk.ctrl reads", () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  describe("getAllVendorRisksAllProjects", () => {
    it("returns 200 and forwards organizationId, the filter, and the caller", async () => {
      mockAllProjects.mockResolvedValue(risks as any);
      const req = createReq({ query: { filter: "deleted" } });
      const res = createRes();

      await getAllVendorRisksAllProjects(req, res);

      expect(mockAllProjects).toHaveBeenCalledWith(1, "deleted", { userId: 1, role: "Admin" });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: risks });
    });

    it("returns 400 when the filter is not active, deleted, or all", async () => {
      const req = createReq({ query: { filter: "archived" } });
      const res = createRes();

      await getAllVendorRisksAllProjects(req, res);

      expect(mockAllProjects).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: "Bad Request", data: INVALID_FILTER });
    });

    it("returns 500 when the query throws", async () => {
      mockAllProjects.mockRejectedValue(new Error("DB error"));
      const req = createReq({ query: { filter: "all" } });
      const res = createRes();

      await getAllVendorRisksAllProjects(req, res);

      expect(mockAllProjects).toHaveBeenCalledWith(1, "all", { userId: 1, role: "Admin" });
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("getAllVendorRisks", () => {
    it("returns 200 and forwards the project id and organizationId", async () => {
      mockByProject.mockResolvedValue(risks as any);
      const req = createReq({ params: { id: "4" }, query: { filter: "active" } });
      const res = createRes();

      await getAllVendorRisks(req, res);

      expect(mockByProject).toHaveBeenCalledWith(4, 1, "active");
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: risks });
    });

    it("returns 200 with an empty list and does not query when the project id is not numeric", async () => {
      const req = createReq({ params: { id: "plugin-prefix-2" }, query: { filter: "active" } });
      const res = createRes();

      await getAllVendorRisks(req, res);

      expect(mockByProject).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [] });
    });

    it("returns 204 when the query is falsy", async () => {
      mockByProject.mockResolvedValue(null as any);
      const req = createReq({ params: { id: "4" }, query: { filter: "active" } });
      const res = createRes();

      await getAllVendorRisks(req, res);

      expect(mockByProject).toHaveBeenCalledWith(4, 1, "active");
      expect(res.status).toHaveBeenCalledWith(204);
      expect(res.json).toHaveBeenCalledWith({ message: "No Content", data: null });
    });

    it("returns 500 when the query throws", async () => {
      mockByProject.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "4" }, query: { filter: "active" } });
      const res = createRes();

      await getAllVendorRisks(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("getAllVendorRisksByVendorId", () => {
    it("returns 200 and forwards the vendor id and organizationId", async () => {
      mockByVendor.mockResolvedValue(risks as any);
      const req = createReq({ params: { id: "6" }, query: { filter: "all" } });
      const res = createRes();

      await getAllVendorRisksByVendorId(req, res);

      expect(mockByVendor).toHaveBeenCalledWith(6, 1, "all");
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: risks });
    });

    it("returns 400 when the vendor id is not a positive integer", async () => {
      const req = createReq({ params: { id: "0" }, query: { filter: "active" } });
      const res = createRes();

      await getAllVendorRisksByVendorId(req, res);

      expect(mockByVendor).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: "Bad Request", data: "Invalid vendor ID" });
    });

    it("returns 400 when the filter is not active, deleted, or all", async () => {
      const req = createReq({ params: { id: "6" }, query: { filter: "archived" } });
      const res = createRes();

      await getAllVendorRisksByVendorId(req, res);

      expect(mockByVendor).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: "Bad Request", data: INVALID_FILTER });
    });

    it("returns 204 when the query is falsy", async () => {
      mockByVendor.mockResolvedValue(null as any);
      const req = createReq({ params: { id: "6" }, query: { filter: "active" } });
      const res = createRes();

      await getAllVendorRisksByVendorId(req, res);

      expect(mockByVendor).toHaveBeenCalledWith(6, 1, "active");
      expect(res.status).toHaveBeenCalledWith(204);
      expect(res.json).toHaveBeenCalledWith({ message: "No Content", data: null });
    });
  });

  describe.each([
    ["getVendorRiskById", getVendorRiskById, false],
    ["getVendorRiskByIdIncludingDeleted", getVendorRiskByIdIncludingDeleted, true],
  ] as const)("%s", (_name, handler, includeDeleted) => {
    const risk = { id: 9, risk_name: "Data residency", is_deleted: includeDeleted };

    it("returns 200 and forwards organizationId and whether deleted rows are included", async () => {
      mockById.mockResolvedValue(risk as any);
      const req = createReq({ params: { id: "9" } });
      const res = createRes();

      await handler(req, res);

      expect(mockById).toHaveBeenCalledWith(9, 1, includeDeleted);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: risk });
    });

    it("returns 400 when the id is not a positive integer", async () => {
      const req = createReq({ params: { id: "abc" } });
      const res = createRes();

      await handler(req, res);

      expect(mockById).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid vendor risk ID",
      });
    });

    it("returns 404 when the query is falsy", async () => {
      mockById.mockResolvedValue(null as any);
      const req = createReq({ params: { id: "9" } });
      const res = createRes();

      await handler(req, res);

      expect(mockById).toHaveBeenCalledWith(9, 1, includeDeleted);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: "Not Found", data: null });
    });

    it("returns 500 when the query throws", async () => {
      mockById.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "9" } });
      const res = createRes();

      await handler(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("getVendorRisksByFrameworkId", () => {
    it("returns 200 and forwards the framework id and organizationId", async () => {
      mockByFramework.mockResolvedValue(risks as any);
      const req = createReq({ params: { id: "3" }, query: { filter: "deleted" } });
      const res = createRes();

      await getVendorRisksByFrameworkId(req, res);

      expect(mockByFramework).toHaveBeenCalledWith(3, 1, "deleted");
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: risks });
    });

    it("returns 400 when the framework id is not a positive integer", async () => {
      const req = createReq({ params: { id: "0" }, query: { filter: "active" } });
      const res = createRes();

      await getVendorRisksByFrameworkId(req, res);

      expect(mockByFramework).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid framework id",
      });
    });

    it("returns 400 when the filter is not active, deleted, or all", async () => {
      const req = createReq({ params: { id: "3" }, query: { filter: "archived" } });
      const res = createRes();

      await getVendorRisksByFrameworkId(req, res);

      expect(mockByFramework).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: "Bad Request", data: INVALID_FILTER });
    });

    it("returns 500 when the query throws", async () => {
      mockByFramework.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "3" }, query: { filter: "all" } });
      const res = createRes();

      await getVendorRisksByFrameworkId(req, res);

      expect(mockByFramework).toHaveBeenCalledWith(3, 1, "all");
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });
});
