import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request } from "express";

jest.mock("../../utils/nist_ai_rmf.category.utils", () => ({
  getAllNISTAIRMFCategoriesBytitleQuery: jest.fn(),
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

import { getAllNISTAIRMFCategoriesByfunctionId } from "../nist_ai_rmf.category.ctrl";
import { getAllNISTAIRMFCategoriesBytitleQuery } from "../../utils/nist_ai_rmf.category.utils";
import { logEvent } from "../../utils/logger/dbLogger";

const mockGetByTitle = getAllNISTAIRMFCategoriesBytitleQuery as jest.MockedFunction<
  typeof getAllNISTAIRMFCategoriesBytitleQuery
>;
const mockLogEvent = logEvent as jest.MockedFunction<typeof logEvent>;

const category = { id: 4, title: "GOVERN 1", function: "GOVERN" };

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

describe("nist_ai_rmf.category.ctrl", () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  describe("getAllNISTAIRMFCategoriesByfunctionId", () => {
    it("returns 200 for a string title and forwards organizationId", async () => {
      mockGetByTitle.mockResolvedValue([category] as any);
      const req = createReq({ params: { title: "Govern" } });
      const res = createRes();

      await getAllNISTAIRMFCategoriesByfunctionId(req, res);

      expect(mockGetByTitle).toHaveBeenCalledWith("Govern", 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [category] });
    });

    it("unwraps a one-element title array before the query", async () => {
      mockGetByTitle.mockResolvedValue([category] as any);
      const req = createReq({ params: { title: ["Govern"] } });
      const res = createRes();

      await getAllNISTAIRMFCategoriesByfunctionId(req, res);

      expect(mockGetByTitle).toHaveBeenCalledWith("Govern", 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [category] });
    });

    it("returns 404 when the query returns an empty list", async () => {
      mockGetByTitle.mockResolvedValue([] as any);
      const req = createReq({ params: { title: "Govern" } });
      const res = createRes();

      await getAllNISTAIRMFCategoriesByfunctionId(req, res);

      expect(mockGetByTitle).toHaveBeenCalledWith("Govern", 1);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: "Not Found", data: [] });
    });

    it("returns 500 when the query throws", async () => {
      mockGetByTitle.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { title: "Govern" } });
      const res = createRes();

      await getAllNISTAIRMFCategoriesByfunctionId(req, res);

      expect(mockGetByTitle).toHaveBeenCalledWith("Govern", 1);
      expect(mockLogEvent).toHaveBeenCalledWith(
        "Error",
        "Failed to retrieve NIST AI RMF categories by function ID: DB error",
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
