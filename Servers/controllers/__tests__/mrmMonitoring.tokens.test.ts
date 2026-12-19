import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request } from "express";

jest.mock("../../utils/mrmMonitoring.utils", () => ({
  createIngestionTokenQuery: jest.fn(),
  createMetricKeyQuery: jest.fn(),
  createThresholdQuery: jest.fn(),
  deleteThresholdQuery: jest.fn(),
  flagModelForRevalidationQuery: jest.fn(),
  generateIngestionTokenPlaintext: jest.fn(() => "plain-token"),
  getBreachHistoryQuery: jest.fn(),
  getIngestionTokensQuery: jest.fn(),
  getMetricKeysQuery: jest.fn(),
  getMetricTrendQuery: jest.fn(),
  getModelLabelQuery: jest.fn(),
  getModelMonitoringQuery: jest.fn(),
  getThresholdByIdQuery: jest.fn(),
  getThresholdsQuery: jest.fn(),
  hashIngestionToken: jest.fn((value: string) => `hash:${value}`),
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
  createIngestionToken,
  getIngestionTokens,
  revokeIngestionToken,
  rotateIngestionToken,
} from "../mrmMonitoring.ctrl";
import {
  createIngestionTokenQuery,
  generateIngestionTokenPlaintext,
  getIngestionTokensQuery,
  hashIngestionToken,
  modelExistsForOrgQuery,
  revokeIngestionTokenQuery,
  rotateIngestionTokenQuery,
} from "../../utils/mrmMonitoring.utils";

const mockCreate = createIngestionTokenQuery as jest.MockedFunction<
  typeof createIngestionTokenQuery
>;
const mockList = getIngestionTokensQuery as jest.MockedFunction<typeof getIngestionTokensQuery>;
const mockRotate = rotateIngestionTokenQuery as jest.MockedFunction<
  typeof rotateIngestionTokenQuery
>;
const mockRevoke = revokeIngestionTokenQuery as jest.MockedFunction<
  typeof revokeIngestionTokenQuery
>;
const mockExists = modelExistsForOrgQuery as jest.MockedFunction<typeof modelExistsForOrgQuery>;
const mockPlaintext = generateIngestionTokenPlaintext as jest.MockedFunction<
  typeof generateIngestionTokenPlaintext
>;
const mockHash = hashIngestionToken as jest.MockedFunction<typeof hashIngestionToken>;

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

describe("mrmMonitoring ingestion tokens", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPlaintext.mockReturnValue("plain-token");
    mockHash.mockImplementation((value: string) => `hash:${value}`);
  });
  afterEach(() => jest.restoreAllMocks());

  describe("createIngestionToken", () => {
    const created = { id: 8, name: "ci", token_hash: "hash:plain-token" };

    it("returns 201 with the plaintext and stores only the hash", async () => {
      mockExists.mockResolvedValue(true as never);
      mockCreate.mockResolvedValue(created as never);
      const req = createReq({
        body: { name: "ci", model_inventory_id: 4 },
      } as Partial<Request>);
      const res = createRes();

      await createIngestionToken(req, res);

      expect(mockExists).toHaveBeenCalledWith(4, 1);
      expect(mockCreate).toHaveBeenCalledWith(1, {
        name: "ci",
        model_inventory_id: 4,
        token_hash: "hash:plain-token",
        created_by: 2,
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        message: "Created",
        data: { id: 8, name: "ci", token: "plain-token" },
      });
      expect(res.json.mock.calls[0][0].data).not.toHaveProperty("token_hash");
    });

    it("returns 400 when the name is empty", async () => {
      const req = createReq({ body: { name: "" } } as Partial<Request>);
      const res = createRes();

      await createIngestionToken(req, res);

      expect(mockCreate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "A token name is required",
      });
    });

    it("returns 404 when the pinned model is not in the organization", async () => {
      mockExists.mockResolvedValue(false as never);
      const req = createReq({
        body: { name: "ci", model_inventory_id: 4 },
      } as Partial<Request>);
      const res = createRes();

      await createIngestionToken(req, res);

      expect(mockCreate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Model not found",
      });
    });

    it("returns 500 when the create query throws", async () => {
      mockCreate.mockRejectedValueOnce(new Error("write failed"));
      const req = createReq({ body: { name: "ci" } } as Partial<Request>);
      const res = createRes();

      await createIngestionToken(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        error: "write failed",
      });
    });
  });

  describe("getIngestionTokens", () => {
    it("returns 200 with no hash and no plaintext", async () => {
      const row = { id: 8, name: "ci", token_hash: "hash:stored" };
      mockList.mockResolvedValue([row] as never);
      const req = createReq();
      const res = createRes();

      await getIngestionTokens(req, res);

      expect(mockList).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: [{ id: 8, name: "ci" }],
      });
      const body = res.json.mock.calls[0][0];
      expect(body.data[0]).not.toHaveProperty("token");
      expect(body.data[0]).not.toHaveProperty("token_hash");
    });

    it("returns 500 when the query throws", async () => {
      mockList.mockRejectedValueOnce(new Error("db down"));
      const req = createReq();
      const res = createRes();

      await getIngestionTokens(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        error: "db down",
      });
    });
  });

  describe("rotateIngestionToken", () => {
    const rotated = { id: 5, name: "ci", token_hash: "hash:plain-token" };

    it("returns 200 with the new plaintext and stores only the hash", async () => {
      mockRotate.mockResolvedValue(rotated as never);
      const req = createReq({ params: { id: "5" } } as Partial<Request>);
      const res = createRes();

      await rotateIngestionToken(req, res);

      expect(mockRotate).toHaveBeenCalledWith(5, 1, "hash:plain-token");
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: { id: 5, name: "ci", token: "plain-token" },
      });
      expect(res.json.mock.calls[0][0].data).not.toHaveProperty("token_hash");
    });

    it("returns 400 when the id is not a number", async () => {
      const req = createReq({ params: { id: "abc" } } as Partial<Request>);
      const res = createRes();

      await rotateIngestionToken(req, res);

      expect(mockRotate).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid token id",
      });
    });

    it("returns 404 when the query is falsy", async () => {
      mockRotate.mockResolvedValue(null as never);
      const req = createReq({ params: { id: "5" } } as Partial<Request>);
      const res = createRes();

      await rotateIngestionToken(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Active ingestion token not found",
      });
    });
  });

  describe("revokeIngestionToken", () => {
    const revoked = { id: 5, name: "ci", token_hash: "hash:stored" };

    it("returns 200 and forwards organizationId 1", async () => {
      mockRevoke.mockResolvedValue(revoked as never);
      const req = createReq({ params: { id: "5" } } as Partial<Request>);
      const res = createRes();

      await revokeIngestionToken(req, res);

      expect(mockRevoke).toHaveBeenCalledWith(5, 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: { id: 5, name: "ci" },
      });
      expect(res.json.mock.calls[0][0].data).not.toHaveProperty("token");
      expect(res.json.mock.calls[0][0].data).not.toHaveProperty("token_hash");
    });

    it("returns 400 when the id is not a number", async () => {
      const req = createReq({ params: { id: "abc" } } as Partial<Request>);
      const res = createRes();

      await revokeIngestionToken(req, res);

      expect(mockRevoke).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid token id",
      });
    });

    it("returns 404 when the query is falsy", async () => {
      mockRevoke.mockResolvedValue(null as never);
      const req = createReq({ params: { id: "5" } } as Partial<Request>);
      const res = createRes();

      await revokeIngestionToken(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Active ingestion token not found",
      });
    });

    it("returns 500 when the query throws", async () => {
      mockRevoke.mockRejectedValueOnce(new Error("write failed"));
      const req = createReq({ params: { id: "5" } } as Partial<Request>);
      const res = createRes();

      await revokeIngestionToken(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        error: "write failed",
      });
    });
  });
});
