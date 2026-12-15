import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request } from "express";
import { MrmEvalStatus } from "../../domain.layer/enums/mrmMonitoring.enum";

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
    401: (data: any) => ({ message: "Unauthorized", data }),
    403: (data: any) => ({ message: "Forbidden", data }),
    404: (data: any) => ({ message: "Not Found", data }),
    409: (data: any) => ({ message: "Conflict", data }),
    422: (data: any) => ({ message: "Unprocessable Entity", data }),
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

import * as monitoring from "../mrmMonitoring.ctrl";
import { sequelize } from "../../database/db";
import { dispatchAlerts } from "../../utils/mrmAlerts.utils";
import { getMrmOrgSettings } from "../../utils/mrmSettings.utils";
import {
  ingestPointQuery,
  normalizeSegment,
  normalizeWindow,
  resolveModelByExternalKeyQuery,
} from "../../utils/mrmMonitoring.utils";

const mockResolve = resolveModelByExternalKeyQuery as jest.MockedFunction<
  typeof resolveModelByExternalKeyQuery
>;
const mockIngest = ingestPointQuery as jest.MockedFunction<typeof ingestPointQuery>;
const mockWindow = normalizeWindow as jest.MockedFunction<typeof normalizeWindow>;
const mockSegment = normalizeSegment as jest.MockedFunction<typeof normalizeSegment>;
const mockDispatch = dispatchAlerts as jest.MockedFunction<typeof dispatchAlerts>;
const mockSettings = getMrmOrgSettings as jest.MockedFunction<typeof getMrmOrgSettings>;

const AT = "2026-01-15T12:00:00.000Z";

let tx: { commit: jest.Mock; rollback: jest.Mock };

function createReq(overrides?: Partial<Request> & { mrmIngestionToken?: unknown }): any {
  return {
    t: (k: string) => k,
    body: { metric: "accuracy", value: 0.91, at: AT },
    params: { externalModelKey: "credit-model" },
    query: {},
    mrmIngestionToken: { tokenId: 5, organizationId: 1, modelInventoryId: null },
    ...overrides,
  };
}

function createRes(): any {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe("ingestMetrics", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    tx = {
      commit: jest.fn().mockResolvedValue(undefined),
      rollback: jest.fn().mockResolvedValue(undefined),
    };
    (sequelize.transaction as jest.Mock).mockResolvedValue(tx);
    mockWindow.mockImplementation((value?: string | null) => (value == null ? "" : value));
    mockSegment.mockImplementation((value?: string | null) =>
      value == null || value === "" ? "overall" : value,
    );
    // Same-file call: this replaces the export only. An "ok" evaluation makes
    // the real function return before it dispatches alerts.
    jest.spyOn(monitoring, "handleBreaches").mockResolvedValue(undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it("returns 200 for one valid point and forwards the token organization", async () => {
    mockResolve.mockResolvedValue(4 as never);
    mockIngest.mockResolvedValue({
      duplicate: false,
      metricId: 11,
      evaluation: { status: MrmEvalStatus.OK },
    } as never);
    const req = createReq();
    const res = createRes();

    await monitoring.ingestMetrics(req, res);

    expect(mockResolve).toHaveBeenCalledWith(1, "credit-model");
    expect(mockIngest).toHaveBeenCalledWith(
      1,
      4,
      5,
      expect.objectContaining({
        metric: "accuracy",
        value: 0.91,
        at: new Date(AT),
        window: "",
        segment: "overall",
        context: null,
      }),
      tx,
    );
    expect(tx.commit).toHaveBeenCalled();
    expect(tx.rollback).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockSettings).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      message: "OK",
      data: {
        accepted: 1,
        results: [
          {
            metric: "accuracy",
            at: AT,
            status: MrmEvalStatus.OK,
            pointId: 11,
          },
        ],
      },
    });
  });

  it("returns 400 when the model key is empty", async () => {
    const req = createReq({ params: { externalModelKey: "" } } as Partial<Request>);
    const res = createRes();

    await monitoring.ingestMetrics(req, res);

    expect(mockResolve).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      message: "Bad Request",
      data: "A model key is required",
    });
  });

  it("returns 422 when the point value is not a finite number", async () => {
    const req = createReq({
      body: { metric: "accuracy", value: Number.NaN, at: AT },
    } as Partial<Request>);
    const res = createRes();

    await monitoring.ingestMetrics(req, res);

    expect(mockResolve).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json).toHaveBeenCalledWith({
      message: "Unprocessable Entity",
      data: {
        message: "One or more points are invalid",
        errors: [{ index: 0, errors: ["value is required and must be a finite number"] }],
      },
    });
  });

  it("returns 404 when the external key does not resolve", async () => {
    mockResolve.mockResolvedValue(null as never);
    const req = createReq();
    const res = createRes();

    await monitoring.ingestMetrics(req, res);

    expect(mockResolve).toHaveBeenCalledWith(1, "credit-model");
    expect(mockIngest).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({
      message: "Not Found",
      data: "Model not found for this key",
    });
  });

  it("returns 403 when the token is pinned to a different model", async () => {
    mockResolve.mockResolvedValue(4 as never);
    const req = createReq({
      mrmIngestionToken: { tokenId: 5, organizationId: 1, modelInventoryId: 9 },
    } as Partial<Request>);
    const res = createRes();

    await monitoring.ingestMetrics(req, res);

    expect(sequelize.transaction).not.toHaveBeenCalled();
    expect(mockIngest).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      message: "Forbidden",
      data: "This token is not scoped to this model",
    });
  });

  it("returns 500 and rolls back when the ingest query throws", async () => {
    mockResolve.mockResolvedValue(4 as never);
    mockIngest.mockRejectedValueOnce(new Error("write failed"));
    const req = createReq();
    const res = createRes();

    await monitoring.ingestMetrics(req, res);

    expect(tx.rollback).toHaveBeenCalled();
    expect(tx.commit).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      message: "Internal Server Error",
      data: "write failed",
    });
  });
});
