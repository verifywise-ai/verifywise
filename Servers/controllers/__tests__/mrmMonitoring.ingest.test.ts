import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { Request } from "express";
import {
  MrmBreachAction,
  MrmEvalStatus,
  MrmThresholdSeverity,
} from "../../domain.layer/enums/mrmMonitoring.enum";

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

import { ingestMetrics } from "../mrmMonitoring.ctrl";
import { sequelize } from "../../database/db";
import {
  dispatchAlerts,
  getAlertRecipientsUnion,
  maybeAutoOpenFindingForBreach,
} from "../../utils/mrmAlerts.utils";
import { getMrmOrgSettings } from "../../utils/mrmSettings.utils";
import { triggerRevalidation } from "../../utils/mrmRevalidation.utils";
import {
  flagModelForRevalidationQuery,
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
const mockFlag = flagModelForRevalidationQuery as jest.MockedFunction<
  typeof flagModelForRevalidationQuery
>;
const mockRecipients = getAlertRecipientsUnion as jest.MockedFunction<
  typeof getAlertRecipientsUnion
>;
const mockAutoFinding = maybeAutoOpenFindingForBreach as jest.MockedFunction<
  typeof maybeAutoOpenFindingForBreach
>;
const mockTrigger = triggerRevalidation as jest.MockedFunction<typeof triggerRevalidation>;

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
    mockSettings.mockResolvedValue({
      breach_auto_open_finding: false,
      alert_email_enabled: false,
    } as never);
    mockRecipients.mockResolvedValue([10] as never);
    mockAutoFinding.mockResolvedValue(undefined as never);
    mockFlag.mockResolvedValue(undefined as never);
    mockTrigger.mockResolvedValue(undefined as never);
    mockDispatch.mockResolvedValue(undefined as never);
  });

  it("returns 200 for one valid point and forwards the token organization", async () => {
    mockResolve.mockResolvedValue(4 as never);
    mockIngest.mockResolvedValue({
      duplicate: false,
      metricId: 11,
      evaluation: { status: MrmEvalStatus.OK },
    } as never);
    const req = createReq();
    const res = createRes();

    await ingestMetrics(req, res);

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
    expect(mockFlag).not.toHaveBeenCalled();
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

  it("flags the model and dispatches an alert for a breach, using the token organization", async () => {
    mockResolve.mockResolvedValue(4 as never);
    mockIngest.mockResolvedValue({
      duplicate: false,
      metricId: 11,
      evaluation: {
        status: MrmEvalStatus.BREACH,
        threshold: {
          breach_action: MrmBreachAction.NOTIFY_FLAG_REVALIDATION,
          severity: MrmThresholdSeverity.HIGH,
        },
      },
    } as never);
    const req = createReq();
    const res = createRes();

    await ingestMetrics(req, res);

    expect(mockFlag).toHaveBeenCalledWith(1, 4, expect.stringContaining("accuracy"), tx);
    expect(mockDispatch.mock.calls[0][0]).toBe(1);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data.results[0].status).toBe(MrmEvalStatus.BREACH);
  });

  it("returns 400 when the model key is empty", async () => {
    const req = createReq({ params: { externalModelKey: "" } } as Partial<Request>);
    const res = createRes();

    await ingestMetrics(req, res);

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

    await ingestMetrics(req, res);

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

  it("returns 422 when the batch is empty", async () => {
    const req = createReq({ body: { points: [] } } as Partial<Request>);
    const res = createRes();

    await ingestMetrics(req, res);

    expect(mockIngest).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json).toHaveBeenCalledWith({
      message: "Unprocessable Entity",
      data: { message: "points must contain at least one point", errors: [] },
    });
  });

  it("returns 422 for a mixed batch and writes nothing", async () => {
    const req = createReq({
      body: {
        points: [
          { metric: "accuracy", value: 0.91, at: AT },
          { metric: "accuracy", value: Number.NaN, at: AT },
        ],
      },
    } as Partial<Request>);
    const res = createRes();

    await ingestMetrics(req, res);

    expect(mockIngest).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json.mock.calls[0][0].data.errors).toEqual([
      { index: 1, errors: ["value is required and must be a finite number"] },
    ]);
  });

  it("returns 200 for a duplicate point and does not dispatch", async () => {
    mockResolve.mockResolvedValue(4 as never);
    mockIngest.mockResolvedValue({
      duplicate: true,
      metricId: null,
      evaluation: null,
    } as never);
    const req = createReq();
    const res = createRes();

    await ingestMetrics(req, res);

    expect(mockDispatch).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      message: "OK",
      data: {
        accepted: 0,
        results: [
          {
            metric: "accuracy",
            at: AT,
            status: "duplicate",
            duplicate: true,
            pointId: null,
          },
        ],
      },
    });
  });

  it("returns 401 when the ingestion token is missing", async () => {
    const req = createReq({ mrmIngestionToken: undefined } as Partial<Request>);
    const res = createRes();

    await ingestMetrics(req, res);

    expect(mockResolve).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      message: "Unauthorized",
      data: "Missing or invalid ingestion token",
    });
  });

  it("returns 404 when the external key does not resolve", async () => {
    mockResolve.mockResolvedValue(null as never);
    const req = createReq();
    const res = createRes();

    await ingestMetrics(req, res);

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

    await ingestMetrics(req, res);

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

    await ingestMetrics(req, res);

    expect(tx.rollback).toHaveBeenCalled();
    expect(tx.commit).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      message: "Internal Server Error",
      error: "write failed",
    });
  });
});
