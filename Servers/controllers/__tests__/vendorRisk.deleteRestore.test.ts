import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request } from "express";
import { ValidationException } from "../../domain.layer/exceptions/custom.exception";

jest.mock("../../database/db", () => ({
  sequelize: {
    query: jest.fn().mockResolvedValue([]),
    transaction: jest.fn(),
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
    202: (data: any) => ({ message: "Accepted", data }),
    400: (data: any) => ({ message: "Bad Request", data }),
    404: (data: any) => ({ message: "Not Found", data }),
    500: (data: any) => ({ message: "Internal Server Error", data }),
  },
}));

jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req: any, error: any) => (error as Error).message),
}));

import { deleteVendorRiskById, restoreVendorRiskById } from "../vendorRisk.ctrl";
import { getVendorRiskByIdQuery, restoreVendorRiskByIdQuery } from "../../utils/vendorRisk.utils";
import { deleteVendorRisk } from "../../services/vendorRisk.service";
import { enqueueVendorRiskLinkRecompute } from "../../services/automations/automationProducer";
import { sequelize } from "../../database/db";

const mockDelete = deleteVendorRisk as jest.MockedFunction<typeof deleteVendorRisk>;
const mockRestore = restoreVendorRiskByIdQuery as jest.MockedFunction<
  typeof restoreVendorRiskByIdQuery
>;
const mockRead = getVendorRiskByIdQuery as jest.MockedFunction<typeof getVendorRiskByIdQuery>;
const mockEnqueue = enqueueVendorRiskLinkRecompute as jest.MockedFunction<
  typeof enqueueVendorRiskLinkRecompute
>;

const restored = { id: 9, risk_name: "Data residency", is_deleted: false };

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

function transactionOf() {
  const transaction = { commit: jest.fn(), rollback: jest.fn() };
  (sequelize.transaction as jest.Mock).mockResolvedValue(transaction);
  return transaction;
}

describe("vendorRisk.ctrl delete and restore", () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  describe("deleteVendorRiskById", () => {
    it("returns 202 and passes the caller to the service", async () => {
      mockDelete.mockResolvedValue(true);
      const req = createReq({ params: { id: "9" } });
      const res = createRes();

      await deleteVendorRiskById(req, res);

      expect(mockDelete).toHaveBeenCalledWith(9, { userId: 1, organizationId: 1 });
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith({ message: "Accepted", data: true });
    });

    it("returns 400 when the id is not a positive integer", async () => {
      const req = createReq({ params: { id: "0" } });
      const res = createRes();

      await deleteVendorRiskById(req, res);

      expect(mockDelete).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid vendor risk ID",
      });
    });

    it("returns 404 when the service returns nothing", async () => {
      mockDelete.mockResolvedValue(false);
      const req = createReq({ params: { id: "9" } });
      const res = createRes();

      await deleteVendorRiskById(req, res);

      expect(mockDelete).toHaveBeenCalledWith(9, { userId: 1, organizationId: 1 });
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: "Not Found", data: {} });
    });

    it("returns 400 when the service throws a validation error", async () => {
      mockDelete.mockRejectedValue(new ValidationException("risk description is required"));
      const req = createReq({ params: { id: "9" } });
      const res = createRes();

      await deleteVendorRiskById(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "risk description is required",
      });
    });
  });

  describe("restoreVendorRiskById", () => {
    it("returns 200, commits, reads the risk back, and enqueues recompute", async () => {
      const transaction = transactionOf();
      mockRestore.mockResolvedValue(true as any);
      mockRead.mockResolvedValue(restored as any);
      const req = createReq({ params: { id: "9" } });
      const res = createRes();

      await restoreVendorRiskById(req, res);

      expect(mockRestore).toHaveBeenCalledWith(9, 1, transaction, 1);
      expect(transaction.commit).toHaveBeenCalled();
      expect(transaction.rollback).not.toHaveBeenCalled();
      expect(mockEnqueue).toHaveBeenCalledWith(1, 9);
      expect(mockRead).toHaveBeenCalledWith(9, 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: restored });
    });

    it("returns 400 before opening a transaction when the id is not a positive integer", async () => {
      const req = createReq({ params: { id: "abc" } });
      const res = createRes();

      await restoreVendorRiskById(req, res);

      expect(sequelize.transaction).not.toHaveBeenCalled();
      expect(mockRestore).not.toHaveBeenCalled();
      expect(mockEnqueue).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid vendor risk ID",
      });
    });

    it("returns 404 and rolls back when there is no deleted risk", async () => {
      const transaction = transactionOf();
      mockRestore.mockResolvedValue(false as any);
      const req = createReq({ params: { id: "9" } });
      const res = createRes();

      await restoreVendorRiskById(req, res);

      expect(transaction.rollback).toHaveBeenCalled();
      expect(transaction.commit).not.toHaveBeenCalled();
      expect(mockEnqueue).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: "Not Found", data: {} });
    });

    it("returns 500 and rolls back when the restore query throws", async () => {
      const transaction = transactionOf();
      mockRestore.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "9" } });
      const res = createRes();

      await restoreVendorRiskById(req, res);

      expect(transaction.rollback).toHaveBeenCalled();
      expect(transaction.commit).not.toHaveBeenCalled();
      expect(mockEnqueue).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });
});
