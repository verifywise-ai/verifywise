import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request } from "express";

jest.mock("../../utils/nist_ai_rmf.function.utils", () => ({
  getAllNISTAIRMFfunctionsQuery: jest.fn(),
  getNISTAIRMFfunctionByIdQuery: jest.fn(),
}));

jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn() },
  logStructured: jest.fn(),
}));

jest.mock("../../utils/logger/dbLogger", () => ({
  logEvent: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (data: any) => ({ message: "OK", data }),
    404: (data: any) => ({ message: "Not Found", data }),
    500: (data: any) => ({ message: "Internal Server Error", data }),
  },
}));

jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req: any, error: any) => (error as Error).message),
}));

import { getAllNISTAIRMFfunctions, getNISTAIRMFfunctionById } from "../nist_ai_rmf.function.ctrl";
import {
  getAllNISTAIRMFfunctionsQuery,
  getNISTAIRMFfunctionByIdQuery,
} from "../../utils/nist_ai_rmf.function.utils";
import { logEvent } from "../../utils/logger/dbLogger";

const mockGetAll = getAllNISTAIRMFfunctionsQuery as jest.MockedFunction<
  typeof getAllNISTAIRMFfunctionsQuery
>;
const mockGetById = getNISTAIRMFfunctionByIdQuery as jest.MockedFunction<
  typeof getNISTAIRMFfunctionByIdQuery
>;
const mockLogEvent = logEvent as jest.MockedFunction<typeof logEvent>;

const govern = { function: "GOVERN", title: "Govern" };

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

describe("nist_ai_rmf.function.ctrl", () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  describe("getAllNISTAIRMFfunctions", () => {
    it("returns 200 with the functions and forwards organizationId", async () => {
      mockGetAll.mockResolvedValue([govern] as any);
      const req = createReq();
      const res = createRes();

      await getAllNISTAIRMFfunctions(req, res);

      expect(mockGetAll).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [govern] });
    });

    it("returns 200 with an empty list when the query returns none", async () => {
      mockGetAll.mockResolvedValue([] as any);
      const req = createReq();
      const res = createRes();

      await getAllNISTAIRMFfunctions(req, res);

      expect(mockGetAll).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [] });
    });

    it("returns 500 when the query throws", async () => {
      mockGetAll.mockRejectedValue(new Error("DB error"));
      const req = createReq();
      const res = createRes();

      await getAllNISTAIRMFfunctions(req, res);

      expect(mockGetAll).toHaveBeenCalledWith(1);
      expect(mockLogEvent).toHaveBeenCalledWith(
        "Error",
        "Failed to retrieve NIST AI RMF functions: DB error",
        1,
        1,
      );
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("getNISTAIRMFfunctionById", () => {
    it("returns 200 and upper-cases the id before the query", async () => {
      mockGetById.mockResolvedValue(govern as any);
      const req = createReq({ params: { id: "map" } });
      const res = createRes();

      await getNISTAIRMFfunctionById(req, res);

      expect(mockGetById).toHaveBeenCalledWith("MAP", 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: govern });
    });

    it("returns 404 when the query result is falsy", async () => {
      mockGetById.mockResolvedValue(null);
      const req = createReq({ params: { id: "govern" } });
      const res = createRes();

      await getNISTAIRMFfunctionById(req, res);

      expect(mockGetById).toHaveBeenCalledWith("GOVERN", 1);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: "Not Found", data: null });
    });

    it("returns 500 when the query throws", async () => {
      mockGetById.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "govern" } });
      const res = createRes();

      await getNISTAIRMFfunctionById(req, res);

      expect(mockGetById).toHaveBeenCalledWith("GOVERN", 1);
      expect(mockLogEvent).toHaveBeenCalledWith(
        "Error",
        "Failed to retrieve NIST AI RMF function: govern",
        1,
        1,
      );
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });
});
