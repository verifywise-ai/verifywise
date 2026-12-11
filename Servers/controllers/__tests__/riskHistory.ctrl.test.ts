import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request } from "express";

jest.mock("../../utils/history/riskHistory.utils", () => ({
  getTimeseriesForTimeframe: jest.fn(),
  getTimeseriesWithInterpolation: jest.fn(),
  getCurrentParameterCounts: jest.fn(),
  recordHistorySnapshot: jest.fn(),
}));

jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn() },
  logStructured: jest.fn(),
}));

jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (data: any) => ({ message: "OK", data }),
    201: (data: any) => ({ message: "Created", data }),
    400: (data: any) => ({ message: "Bad Request", data }),
    500: (data: any) => ({ message: "Internal Server Error", data }),
  },
}));

jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req: any, error: any) => (error as Error).message),
}));

import { createSnapshot, getCurrentCounts, getTimeseries } from "../riskHistory.ctrl";
import {
  getCurrentParameterCounts,
  getTimeseriesForTimeframe,
  recordHistorySnapshot,
} from "../../utils/history/riskHistory.utils";

const mockTimeseries = getTimeseriesForTimeframe as jest.MockedFunction<
  typeof getTimeseriesForTimeframe
>;
const mockCurrentCounts = getCurrentParameterCounts as jest.MockedFunction<
  typeof getCurrentParameterCounts
>;
const mockRecordSnapshot = recordHistorySnapshot as jest.MockedFunction<
  typeof recordHistorySnapshot
>;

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

describe("riskHistory.ctrl", () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  describe("getTimeseries", () => {
    it("returns 200 for a valid timeframe and forwards organizationId", async () => {
      const points = [{ timestamp: new Date("2026-01-01T00:00:00.000Z"), data: { high: 2 } }];
      mockTimeseries.mockResolvedValue(points);
      const req = createReq({ query: { parameter: "severity", timeframe: "7days" } });
      const res = createRes();

      await getTimeseries(req, res);

      expect(mockTimeseries).toHaveBeenCalledWith("severity", "7days", 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: { parameter: "severity", data: points, count: 1 },
      });
    });

    it("returns 400 when parameter is missing", async () => {
      const req = createReq({ query: { timeframe: "7days" } });
      const res = createRes();

      await getTimeseries(req, res);

      expect(mockTimeseries).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Parameter is required",
      });
    });

    it("returns 400 when parameter is not an allowed value", async () => {
      const req = createReq({ query: { parameter: "owner", timeframe: "7days" } });
      const res = createRes();

      await getTimeseries(req, res);

      expect(mockTimeseries).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid parameter. Must be one of: {options}",
      });
    });

    it("returns 400 when timeframe is not an allowed value", async () => {
      const req = createReq({ query: { parameter: "likelihood", timeframe: "2days" } });
      const res = createRes();

      await getTimeseries(req, res);

      expect(mockTimeseries).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid timeframe. Must be one of: {options}",
      });
    });
  });

  describe("getCurrentCounts", () => {
    it("returns 200 and forwards organizationId", async () => {
      const counts = { high: 3, low: 1 };
      mockCurrentCounts.mockResolvedValue(counts);
      const req = createReq({ query: { parameter: "risk_level" } });
      const res = createRes();

      await getCurrentCounts(req, res);

      expect(mockCurrentCounts).toHaveBeenCalledWith("risk_level", 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: { parameter: "risk_level", counts },
      });
    });

    it("returns 400 when parameter is missing", async () => {
      const req = createReq();
      const res = createRes();

      await getCurrentCounts(req, res);

      expect(mockCurrentCounts).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Parameter is required",
      });
    });

    it("returns 500 when the query throws", async () => {
      mockCurrentCounts.mockRejectedValue(new Error("DB error"));
      const req = createReq({ query: { parameter: "mitigation_status" } });
      const res = createRes();

      await getCurrentCounts(req, res);

      expect(mockCurrentCounts).toHaveBeenCalledWith("mitigation_status", 1);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("createSnapshot", () => {
    it("returns 201 with the snapshot JSON and forwards organizationId", async () => {
      const snapshot = { id: 9, parameter: "severity" };
      mockRecordSnapshot.mockResolvedValue({ toJSON: () => snapshot } as any);
      const req = createReq({ body: { parameter: "severity" } });
      const res = createRes();

      await createSnapshot(req, res);

      expect(mockRecordSnapshot).toHaveBeenCalledWith("severity", 1, 1);
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ message: "Created", data: snapshot });
    });

    it("returns 400 when parameter is missing", async () => {
      const req = createReq({ body: {} });
      const res = createRes();

      await createSnapshot(req, res);

      expect(mockRecordSnapshot).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Parameter is required",
      });
    });

    it("returns 500 when recording the snapshot throws", async () => {
      mockRecordSnapshot.mockRejectedValue(new Error("write failed"));
      const req = createReq({ body: { parameter: "likelihood" } });
      const res = createRes();

      await createSnapshot(req, res);

      expect(mockRecordSnapshot).toHaveBeenCalledWith("likelihood", 1, 1);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "write failed",
      });
    });
  });
});
