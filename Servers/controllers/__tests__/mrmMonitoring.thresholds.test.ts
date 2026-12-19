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
  createThreshold,
  deleteThreshold,
  getThresholds,
  updateThreshold,
} from "../mrmMonitoring.ctrl";
import {
  createThresholdQuery,
  deleteThresholdQuery,
  getThresholdByIdQuery,
  getThresholdsQuery,
  modelExistsForOrgQuery,
  updateThresholdQuery,
} from "../../utils/mrmMonitoring.utils";
import {
  MrmBreachAction,
  MrmThresholdOp,
  MrmThresholdSeverity,
} from "../../domain.layer/enums/mrmMonitoring.enum";

const mockList = getThresholdsQuery as jest.MockedFunction<typeof getThresholdsQuery>;
const mockDelete = deleteThresholdQuery as jest.MockedFunction<typeof deleteThresholdQuery>;
const mockCreate = createThresholdQuery as jest.MockedFunction<typeof createThresholdQuery>;
const mockExists = modelExistsForOrgQuery as jest.MockedFunction<typeof modelExistsForOrgQuery>;
const mockGetById = getThresholdByIdQuery as jest.MockedFunction<typeof getThresholdByIdQuery>;
const mockUpdate = updateThresholdQuery as jest.MockedFunction<typeof updateThresholdQuery>;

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

describe("mrmMonitoring thresholds", () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  describe("getThresholds", () => {
    const row = { id: 7, metric: "accuracy" };

    it("returns 200 and queries with organizationId 1", async () => {
      mockList.mockResolvedValue([row] as never);
      const req = createReq({ query: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await getThresholds(req, res);

      expect(mockList).toHaveBeenCalledWith(1, 4, undefined);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [row] });
    });

    it("returns 400 when modelId is present but not a number", async () => {
      const req = createReq({ query: { modelId: "abc" } } as Partial<Request>);
      const res = createRes();

      await getThresholds(req, res);

      expect(mockList).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid model id",
      });
    });

    it("returns 500 when the query throws", async () => {
      mockList.mockRejectedValueOnce(new Error("db down"));
      const req = createReq();
      const res = createRes();

      await getThresholds(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        error: "db down",
      });
    });
  });

  describe("deleteThreshold", () => {
    it("returns 200 with the deleted id", async () => {
      mockDelete.mockResolvedValue(true as never);
      const req = createReq({ params: { id: "7" } } as Partial<Request>);
      const res = createRes();

      await deleteThreshold(req, res);

      expect(mockDelete).toHaveBeenCalledWith(7, 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: { id: 7, deleted: true },
      });
    });

    it("returns 400 when the id is not a number", async () => {
      const req = createReq({ params: { id: "abc" } } as Partial<Request>);
      const res = createRes();

      await deleteThreshold(req, res);

      expect(mockDelete).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid threshold id",
      });
    });

    it("returns 404 when the query is falsy", async () => {
      mockDelete.mockResolvedValue(false);
      const req = createReq({ params: { id: "7" } } as Partial<Request>);
      const res = createRes();

      await deleteThreshold(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Threshold not found",
      });
    });

    it("returns 500 when the query throws", async () => {
      mockDelete.mockRejectedValueOnce(new Error("write failed"));
      const req = createReq({ params: { id: "7" } } as Partial<Request>);
      const res = createRes();

      await deleteThreshold(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        error: "write failed",
      });
    });
  });

  describe("createThreshold", () => {
    const created = { id: 7, metric: "accuracy" };

    it("returns 201 and forwards organizationId 1", async () => {
      mockExists.mockResolvedValue(true as never);
      mockCreate.mockResolvedValue(created as never);
      const req = createReq({
        params: { modelId: "4" },
        body: { metric: "accuracy", op: MrmThresholdOp.GT, value_num: 0.9 },
      } as Partial<Request>);
      const res = createRes();

      await createThreshold(req, res);

      expect(mockExists).toHaveBeenCalledWith(4, 1);
      expect(mockCreate).toHaveBeenCalledWith(1, {
        model_inventory_id: 4,
        metric: "accuracy",
        segment: null,
        window: null,
        op: MrmThresholdOp.GT,
        value_num: 0.9,
        value_lo: null,
        value_hi: null,
        severity: MrmThresholdSeverity.WARN,
        breach_action: MrmBreachAction.NOTIFY,
        active: true,
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ message: "Created", data: created });
    });

    it("returns 400 when the metric is empty", async () => {
      const req = createReq({
        params: { modelId: "4" },
        body: { metric: "", op: MrmThresholdOp.GT, value_num: 0.9 },
      } as Partial<Request>);
      const res = createRes();

      await createThreshold(req, res);

      expect(mockCreate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "A metric is required",
      });
    });

    it("returns 400 when an outside threshold is missing its bounds", async () => {
      const req = createReq({
        params: { modelId: "4" },
        body: { metric: "accuracy", op: MrmThresholdOp.OUTSIDE },
      } as Partial<Request>);
      const res = createRes();

      await createThreshold(req, res);

      expect(mockExists).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "The 'outside' operator requires numeric value_lo and value_hi",
      });
    });

    it("returns 400 when an outside threshold has equal bounds", async () => {
      const req = createReq({
        params: { modelId: "4" },
        body: { metric: "accuracy", op: MrmThresholdOp.OUTSIDE, value_lo: 5, value_hi: 5 },
      } as Partial<Request>);
      const res = createRes();

      await createThreshold(req, res);

      expect(mockExists).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "value_lo must be less than value_hi for the 'outside' operator",
      });
    });

    it("returns 201 for a valid outside threshold and stores a null value_num", async () => {
      mockExists.mockResolvedValue(true as never);
      mockCreate.mockResolvedValue(created as never);
      const req = createReq({
        params: { modelId: "4" },
        body: { metric: "accuracy", op: MrmThresholdOp.OUTSIDE, value_lo: 1, value_hi: 10 },
      } as Partial<Request>);
      const res = createRes();

      await createThreshold(req, res);

      expect(mockCreate).toHaveBeenCalledWith(1, {
        model_inventory_id: 4,
        metric: "accuracy",
        segment: null,
        window: null,
        op: MrmThresholdOp.OUTSIDE,
        value_num: null,
        value_lo: 1,
        value_hi: 10,
        severity: MrmThresholdSeverity.WARN,
        breach_action: MrmBreachAction.NOTIFY,
        active: true,
      });
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it("returns 404 when the model is not in the organization", async () => {
      mockExists.mockResolvedValue(false as never);
      const req = createReq({
        params: { modelId: "4" },
        body: { metric: "accuracy", op: MrmThresholdOp.GT, value_num: 0.9 },
      } as Partial<Request>);
      const res = createRes();

      await createThreshold(req, res);

      expect(mockCreate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Model not found",
      });
    });
  });

  describe("updateThreshold", () => {
    const stored = {
      id: 7,
      op: MrmThresholdOp.OUTSIDE,
      value_num: null,
      value_lo: 1,
      value_hi: 10,
    };
    const updated = { id: 7, op: MrmThresholdOp.OUTSIDE, value_lo: 1, value_hi: 10 };

    it("returns 200 and keeps stored fields the body omits", async () => {
      mockGetById.mockResolvedValue(stored as never);
      mockUpdate.mockResolvedValue(updated as never);
      const req = createReq({ params: { id: "7" }, body: {} } as Partial<Request>);
      const res = createRes();

      await updateThreshold(req, res);

      expect(mockGetById).toHaveBeenCalledWith(7, 1);
      expect(mockUpdate).toHaveBeenCalledWith(7, 1, {
        segment: undefined,
        window: undefined,
        op: undefined,
        value_num: undefined,
        value_lo: undefined,
        value_hi: undefined,
        severity: undefined,
        breach_action: undefined,
        active: undefined,
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: updated });
    });

    it("returns 400 when the id is not a number", async () => {
      const req = createReq({ params: { id: "abc" } } as Partial<Request>);
      const res = createRes();

      await updateThreshold(req, res);

      expect(mockGetById).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid threshold id",
      });
    });

    it("returns 400 when a stored outside band is updated so value_lo is not below value_hi", async () => {
      mockGetById.mockResolvedValue(stored as never);
      const req = createReq({
        params: { id: "7" },
        body: { value_lo: 12 },
      } as Partial<Request>);
      const res = createRes();

      await updateThreshold(req, res);

      expect(mockUpdate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "value_lo must be less than value_hi for the 'outside' operator",
      });
    });

    it("returns 404 when the threshold is not found", async () => {
      mockGetById.mockResolvedValue(null);
      const req = createReq({ params: { id: "7" } } as Partial<Request>);
      const res = createRes();

      await updateThreshold(req, res);

      expect(mockUpdate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Threshold not found",
      });
    });
  });
});
