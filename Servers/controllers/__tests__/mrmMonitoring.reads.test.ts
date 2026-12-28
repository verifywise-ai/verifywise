import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request } from "express";

jest.mock("../../utils/mrmMonitoring.utils", () => ({
  createIngestionTokenQuery: jest.fn(),
  createMetricKeyQuery: jest.fn(),
  createThresholdQuery: jest.fn(),
  deleteThresholdQuery: jest.fn(),
  flagModelForRevalidationQuery: jest.fn(),
  generateIngestionTokenPlaintext: jest.fn(),
  getBreachHistoryQuery: jest.fn(),
  getIngestionTokensQuery: jest.fn(),
  getMetricKeysQuery: jest.fn(),
  getMetricTrendQuery: jest.fn(),
  getModelLabelQuery: jest.fn(),
  getModelMonitoringQuery: jest.fn(),
  getThresholdByIdQuery: jest.fn(),
  getThresholdsQuery: jest.fn(),
  hashIngestionToken: jest.fn(),
  ingestPointQuery: jest.fn(),
  isUniqueViolation: jest.fn(),
  modelExistsForOrgQuery: jest.fn(),
  normalizeSegment: jest.fn(),
  normalizeWindow: jest.fn(),
  resolveModelByExternalKeyQuery: jest.fn(),
  revokeIngestionTokenQuery: jest.fn(),
  rotateIngestionTokenQuery: jest.fn(),
  updateThresholdQuery: jest.fn(),
}));

jest.mock("../../utils/mrmRevalidation.utils", () => ({
  triggerRevalidation: jest.fn(),
}));

jest.mock("../../utils/mrmSettings.utils", () => ({
  getMrmOrgSettings: jest.fn(),
}));

jest.mock("../../utils/mrmAlerts.utils", () => ({
  dispatchAlerts: jest.fn(),
  getAlertRecipientsUnion: jest.fn(),
  maybeAutoOpenFindingForBreach: jest.fn(),
}));

jest.mock("../../constants/emailTemplates", () => ({
  EMAIL_TEMPLATES: {},
}));

jest.mock("../../utils/frontendUrl.utils", () => ({
  frontendBaseUrl: jest.fn(() => "https://app.example"),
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
    403: (data: any) => ({ message: "Forbidden", data }),
    404: (data: any) => ({ message: "Not Found", data }),
    409: (data: any) => ({ message: "Conflict", data }),
    422: (data: any) => ({ message: "Unprocessable Entity", data }),
    500: (error: any) => ({ message: "Internal Server Error", error }),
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

import {
  createMetricKey,
  getBreachHistory,
  getMetricKeys,
  getMetricTrend,
  getModelMonitoring,
} from "../mrmMonitoring.ctrl";
import {
  createMetricKeyQuery,
  getBreachHistoryQuery,
  getMetricKeysQuery,
  getMetricTrendQuery,
  getModelMonitoringQuery,
  isUniqueViolation,
  modelExistsForOrgQuery,
} from "../../utils/mrmMonitoring.utils";

const mockKeys = getMetricKeysQuery as jest.MockedFunction<typeof getMetricKeysQuery>;
const mockCreate = createMetricKeyQuery as jest.MockedFunction<typeof createMetricKeyQuery>;
const mockUnique = isUniqueViolation as jest.MockedFunction<typeof isUniqueViolation>;
const mockMonitoring = getModelMonitoringQuery as jest.MockedFunction<
  typeof getModelMonitoringQuery
>;
const mockExists = modelExistsForOrgQuery as jest.MockedFunction<typeof modelExistsForOrgQuery>;
const mockTrend = getMetricTrendQuery as jest.MockedFunction<typeof getMetricTrendQuery>;
const mockBreaches = getBreachHistoryQuery as jest.MockedFunction<typeof getBreachHistoryQuery>;

function createReq(overrides?: Partial<Request>): any {
  return {
    userId: 2,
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

describe("mrmMonitoring reads", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUnique.mockReturnValue(false);
  });
  afterEach(() => jest.restoreAllMocks());

  describe("getMetricKeys", () => {
    const row = { key: "accuracy", display_name: "Accuracy" };

    it("returns 200 and queries with organizationId 1", async () => {
      mockKeys.mockResolvedValue([row] as never);
      const req = createReq();
      const res = createRes();

      await getMetricKeys(req, res);

      expect(mockKeys).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [row] });
    });

    it("returns 500 when the query throws", async () => {
      mockKeys.mockRejectedValueOnce(new Error("db down"));
      const req = createReq();
      const res = createRes();

      await getMetricKeys(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        error: "db down",
      });
    });
  });

  describe("createMetricKey", () => {
    const created = { key: "accuracy", display_name: null };

    it("returns 201 and forwards organizationId 1", async () => {
      mockCreate.mockResolvedValue(created as never);
      const req = createReq({ body: { key: "accuracy" } } as Partial<Request>);
      const res = createRes();

      await createMetricKey(req, res);

      expect(mockCreate).toHaveBeenCalledWith(1, "accuracy", null);
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ message: "Created", data: created });
    });

    it("returns 400 when the key is empty", async () => {
      const req = createReq({ body: { key: "" } } as Partial<Request>);
      const res = createRes();

      await createMetricKey(req, res);

      expect(mockCreate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "A metric key is required",
      });
    });

    it("returns 409 when the key already exists", async () => {
      mockCreate.mockRejectedValueOnce(new Error("duplicate"));
      mockUnique.mockReturnValue(true);
      const req = createReq({ body: { key: "accuracy" } } as Partial<Request>);
      const res = createRes();

      await createMetricKey(req, res);

      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith({
        message: "Conflict",
        data: "A metric key with this name already exists",
      });
    });

    it("returns 500 when the create query throws for another reason", async () => {
      mockCreate.mockRejectedValueOnce(new Error("write failed"));
      const req = createReq({ body: { key: "accuracy" } } as Partial<Request>);
      const res = createRes();

      await createMetricKey(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        error: "write failed",
      });
    });
  });

  describe("getModelMonitoring", () => {
    const row = { metric: "accuracy", latest: 0.9 };

    it("returns 200 and queries with organizationId 1", async () => {
      mockExists.mockResolvedValue(true as never);
      mockMonitoring.mockResolvedValue([row] as never);
      const req = createReq({ params: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await getModelMonitoring(req, res);

      expect(mockExists).toHaveBeenCalledWith(4, 1);
      expect(mockMonitoring).toHaveBeenCalledWith(1, 4);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [row] });
    });

    it("returns 400 when modelId is not a number", async () => {
      const req = createReq({ params: { modelId: "abc" } } as Partial<Request>);
      const res = createRes();

      await getModelMonitoring(req, res);

      expect(mockExists).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid model id",
      });
    });

    it("returns 404 when the model is not in the organization", async () => {
      mockExists.mockResolvedValue(false as never);
      const req = createReq({ params: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await getModelMonitoring(req, res);

      expect(mockMonitoring).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Model not found",
      });
    });

    it("returns 500 when the query throws", async () => {
      mockExists.mockResolvedValue(true as never);
      mockMonitoring.mockRejectedValueOnce(new Error("db down"));
      const req = createReq({ params: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await getModelMonitoring(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        error: "db down",
      });
    });
  });

  describe("getMetricTrend", () => {
    const row = { bucket: "2026-01-01", value: 0.9 };

    it("returns 200 and queries with organizationId 1", async () => {
      mockExists.mockResolvedValue(true as never);
      mockTrend.mockResolvedValue([row] as never);
      const req = createReq({
        params: { modelId: "4" },
        query: { metric: "accuracy" },
      } as Partial<Request>);
      const res = createRes();

      await getMetricTrend(req, res);

      expect(mockExists).toHaveBeenCalledWith(4, 1);
      expect(mockTrend).toHaveBeenCalledWith(1, 4, "accuracy");
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [row] });
    });

    it("returns 400 when the metric query parameter is missing", async () => {
      const req = createReq({ params: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await getMetricTrend(req, res);

      expect(mockExists).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "A metric query parameter is required",
      });
    });

    it("returns 404 when the model is not in the organization", async () => {
      mockExists.mockResolvedValue(false as never);
      const req = createReq({
        params: { modelId: "4" },
        query: { metric: "accuracy" },
      } as Partial<Request>);
      const res = createRes();

      await getMetricTrend(req, res);

      expect(mockTrend).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Model not found",
      });
    });

    it("returns 500 when the query throws", async () => {
      mockExists.mockResolvedValue(true as never);
      mockTrend.mockRejectedValueOnce(new Error("db down"));
      const req = createReq({
        params: { modelId: "4" },
        query: { metric: "accuracy" },
      } as Partial<Request>);
      const res = createRes();

      await getMetricTrend(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        error: "db down",
      });
    });
  });

  describe("getBreachHistory", () => {
    const row = { metric: "accuracy", value: 0.4 };

    it("returns 200 and queries with organizationId 1", async () => {
      mockExists.mockResolvedValue(true as never);
      mockBreaches.mockResolvedValue([row] as never);
      const req = createReq({
        params: { modelId: "4" },
        query: { metric: "accuracy" },
      } as Partial<Request>);
      const res = createRes();

      await getBreachHistory(req, res);

      expect(mockExists).toHaveBeenCalledWith(4, 1);
      expect(mockBreaches).toHaveBeenCalledWith(1, 4, "accuracy");
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [row] });
    });

    it("returns 400 when modelId is not a number", async () => {
      const req = createReq({ params: { modelId: "abc" } } as Partial<Request>);
      const res = createRes();

      await getBreachHistory(req, res);

      expect(mockExists).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid model id",
      });
    });

    it("returns 404 when the model is not in the organization", async () => {
      mockExists.mockResolvedValue(false as never);
      const req = createReq({ params: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await getBreachHistory(req, res);

      expect(mockBreaches).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Model not found",
      });
    });

    it("returns 500 when the query throws", async () => {
      mockExists.mockResolvedValue(true as never);
      mockBreaches.mockRejectedValueOnce(new Error("db down"));
      const req = createReq({ params: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await getBreachHistory(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        error: "db down",
      });
    });
  });
});
