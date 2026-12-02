import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request } from "express";

jest.mock("../../utils/vendorChangeHistory.utils", () => ({
  getVendorChangeHistory: jest.fn(),
}));

jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn() },
  logStructured: jest.fn(),
}));

jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (data: any) => ({ message: "OK", data }),
    400: (data: any) => ({ message: "Bad Request", data }),
    500: (data: any) => ({ message: "Internal Server Error", data }),
  },
}));

jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req: any, error: any) => (error as Error).message),
}));

import { getVendorChangeHistoryById } from "../vendorChangeHistory.ctrl";
import { getVendorChangeHistory } from "../../utils/vendorChangeHistory.utils";

const mockHistory = getVendorChangeHistory as jest.MockedFunction<typeof getVendorChangeHistory>;

const history = { data: [{ id: 1, field: "vendor_name" }], hasMore: false, total: 1 };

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

describe("vendorChangeHistory.ctrl", () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  describe("getVendorChangeHistoryById", () => {
    it("returns 200 with the default limit and offset and forwards organizationId", async () => {
      mockHistory.mockResolvedValue(history);
      const req = createReq({ params: { id: "4" } });
      const res = createRes();

      await getVendorChangeHistoryById(req, res);

      expect(mockHistory).toHaveBeenCalledWith(4, 1, 100, 0);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: history });
    });

    it.each(["abc", "0"])("returns 400 when the id is %s", async (id) => {
      const req = createReq({ params: { id } });
      const res = createRes();

      await getVendorChangeHistoryById(req, res);

      expect(mockHistory).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: "Bad Request", data: "Invalid vendor ID" });
    });

    it("returns 500 when the query throws", async () => {
      mockHistory.mockRejectedValue(new Error("DB error"));
      const req = createReq({ params: { id: "4" } });
      const res = createRes();

      await getVendorChangeHistoryById(req, res);

      expect(mockHistory).toHaveBeenCalledWith(4, 1, 100, 0);
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });
});
