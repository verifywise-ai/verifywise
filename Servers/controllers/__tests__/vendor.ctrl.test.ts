import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { Request, Response } from "express";

jest.mock("../../utils/vendor.utils", () => ({
  getAllVendorsQuery: jest.fn(),
  getVendorByIdQuery: jest.fn(),
  createNewVendorQuery: jest.fn(),
  updateVendorByIdQuery: jest.fn(),
  deleteVendorByIdQuery: jest.fn(),
  getVendorByProjectIdQuery: jest.fn(),
}));
jest.mock("../../utils/vendorChangeHistory.utils", () => ({
  recordVendorCreation: jest.fn().mockResolvedValue(undefined),
  trackVendorChanges: jest.fn().mockResolvedValue([]),
  recordMultipleFieldChanges: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn().mockResolvedValue(undefined),
  logSuccess: jest.fn().mockResolvedValue(undefined),
  logFailure: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (d: any) => ({ message: "OK", data: d }),
    201: (d: any) => ({ message: "Created", data: d }),
    204: (d: any) => ({ message: "No Content", data: d }),
    400: (d: any) => ({ message: "Bad Request", data: d }),
    404: (d: any) => ({ message: "Not Found", data: d }),
    500: (d: any) => ({ message: "Internal Server Error", data: d }),
    202: (d: any) => ({ message: "Accepted", data: d }),
  },
}));
jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req, err) => (err as Error).message),
}));
jest.mock("../../services/inAppNotification.service", () => ({
  notifyUserAssigned: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../database/db", () => ({
  sequelize: {
    query: jest.fn().mockResolvedValue([]),
    transaction: jest.fn().mockResolvedValue({ commit: jest.fn(), rollback: jest.fn() }),
  },
}));
jest.mock("../../services/vendor.service", () => ({
  deleteVendor: jest.fn(),
}));
jest.mock("../../services/vendors/riskSuggestions", () => ({
  getVendorRiskSuggestions: jest.fn(),
}));

import { buildVendor, buildManyVendor } from "../../tests/factories/vendor.factory";
import {
  deleteVendorById,
  getAllVendors,
  getVendorById,
  getVendorByProjectId,
  getVendorRiskSuggestions,
} from "../vendor.ctrl";
import {
  getAllVendorsQuery,
  getVendorByIdQuery,
  getVendorByProjectIdQuery,
} from "../../utils/vendor.utils";
import { deleteVendor } from "../../services/vendor.service";
import { getVendorRiskSuggestions as getVendorRiskSuggestionsService } from "../../services/vendors/riskSuggestions";

const mockGetAllVendorsQuery = getAllVendorsQuery as jest.MockedFunction<typeof getAllVendorsQuery>;
const mockGetVendorByIdQuery = getVendorByIdQuery as jest.MockedFunction<typeof getVendorByIdQuery>;
const mockGetVendorByProjectIdQuery = getVendorByProjectIdQuery as jest.MockedFunction<
  typeof getVendorByProjectIdQuery
>;
const mockDeleteVendor = deleteVendor as jest.MockedFunction<typeof deleteVendor>;
const mockRiskSuggestions = getVendorRiskSuggestionsService as jest.MockedFunction<
  typeof getVendorRiskSuggestionsService
>;

function createMockReq(partial: Partial<Request> = {}): Partial<Request> {
  return {
    organizationId: 1,
    userId: 1,
    role: "Editor",
    t: (key: string) => key,
    ...partial,
  } as Partial<Request>;
}

function createMockRes(): Partial<Response> & { _status?: number; _json?: any } {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.send = jest.fn().mockReturnValue(res);
  return res;
}

describe("vendor.ctrl", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("getAllVendors", () => {
    it("should return 200 with vendors when data exists", async () => {
      const vendors = [buildVendor(), buildVendor({ id: 2, vendor_name: "Global Data" })];
      mockGetAllVendorsQuery.mockResolvedValue(vendors as any);
      const req = createMockReq() as Request;
      const res = createMockRes();

      await getAllVendors(req, res as Response);

      // The reader goes with the read: each vendor names only the use cases they can see.
      expect(mockGetAllVendorsQuery).toHaveBeenCalledWith(1, { userId: 1, role: "Editor" });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: vendors }));
    });

    it("should return 200 with empty array when no vendors exist", async () => {
      mockGetAllVendorsQuery.mockResolvedValue([] as any);
      const req = createMockReq() as Request;
      const res = createMockRes();

      await getAllVendors(req, res as Response);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: [] }));
    });

    it("should return 500 when database throws", async () => {
      mockGetAllVendorsQuery.mockRejectedValue(new Error("DB failure"));
      const req = createMockReq() as Request;
      const res = createMockRes();

      await getAllVendors(req, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Internal Server Error" }),
      );
    });
  });

  describe("getVendorById", () => {
    it("should return 200 with vendor when found", async () => {
      const vendor = buildVendor();
      mockGetVendorByIdQuery.mockResolvedValue(vendor as any);
      const req = createMockReq({ params: { id: "1" } }) as Request;
      const res = createMockRes();

      await getVendorById(req, res as Response);

      expect(mockGetVendorByIdQuery).toHaveBeenCalledWith(1, 1, {
        viewer: { userId: 1, role: "Editor" },
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ data: vendor }));
    });

    it("should return 404 when vendor is not found", async () => {
      mockGetVendorByIdQuery.mockResolvedValue(null as any);
      const req = createMockReq({ params: { id: "99" } }) as Request;
      const res = createMockRes();

      await getVendorById(req, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: "Not Found" }));
    });

    it("should return 500 on unexpected error", async () => {
      mockGetVendorByIdQuery.mockRejectedValue(new Error("DB error"));
      const req = createMockReq({ params: { id: "1" } }) as Request;
      const res = createMockRes();

      await getVendorById(req, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getVendorRiskSuggestions", () => {
    it("should return 400 for a vendor id that is not a positive integer", async () => {
      for (const id of ["abc", "1.5", "0"]) {
        const req = createMockReq({ params: { id } as any }) as Request;
        const res = createMockRes();

        await getVendorRiskSuggestions(req, res as Response);

        expect(res.status).toHaveBeenCalledWith(400);
      }
    });

    it("should return 200 with the suggestion report", async () => {
      const report = { suggestions: [{ id: 4, risk_description: "Data retention" }] };
      mockRiskSuggestions.mockResolvedValue(report as any);
      const req = createMockReq({ params: { id: "7" } }) as Request;
      const res = createMockRes();

      await getVendorRiskSuggestions(req, res as Response);

      expect(mockRiskSuggestions).toHaveBeenCalledWith(7, 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: report });
    });

    it("should return 404 when the vendor is not found", async () => {
      mockRiskSuggestions.mockResolvedValue(null);
      const req = createMockReq({ params: { id: "7" } }) as Request;
      const res = createMockRes();

      await getVendorRiskSuggestions(req, res as Response);

      expect(mockRiskSuggestions).toHaveBeenCalledWith(7, 1);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: "Not Found", data: {} });
    });

    it("should return 500 when the service throws", async () => {
      mockRiskSuggestions.mockRejectedValue(new Error("DB error"));
      const req = createMockReq({ params: { id: "7" } }) as Request;
      const res = createMockRes();

      await getVendorRiskSuggestions(req, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("getVendorByProjectId", () => {
    it("should return 200 and forward the project id and organizationId", async () => {
      const vendor = buildVendor();
      mockGetVendorByProjectIdQuery.mockResolvedValue(vendor as any);
      const req = createMockReq({ params: { id: "3" } }) as Request;
      const res = createMockRes();

      await getVendorByProjectId(req, res as Response);

      expect(mockGetVendorByProjectIdQuery).toHaveBeenCalledWith(3, 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: vendor });
    });

    it("should return 400 when the project id is not a positive integer", async () => {
      const req = createMockReq({ params: { id: "abc" } }) as Request;
      const res = createMockRes();

      await getVendorByProjectId(req, res as Response);

      expect(mockGetVendorByProjectIdQuery).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: "Bad Request", data: "Invalid project ID" });
    });

    it("should return 404 when the query returns null", async () => {
      mockGetVendorByProjectIdQuery.mockResolvedValue(null as any);
      const req = createMockReq({ params: { id: "3" } }) as Request;
      const res = createMockRes();

      await getVendorByProjectId(req, res as Response);

      expect(mockGetVendorByProjectIdQuery).toHaveBeenCalledWith(3, 1);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: "Not Found", data: [] });
    });

    it("should return 500 when the query throws", async () => {
      mockGetVendorByProjectIdQuery.mockRejectedValue(new Error("DB error"));
      const req = createMockReq({ params: { id: "3" } }) as Request;
      const res = createMockRes();

      await getVendorByProjectId(req, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });

  describe("deleteVendorById", () => {
    it("should return 202 and pass the actor", async () => {
      const deleted = buildVendor();
      mockDeleteVendor.mockResolvedValue(deleted as any);
      const req = createMockReq({ params: { id: "5" }, role: "Admin" } as any) as Request;
      const res = createMockRes();

      await deleteVendorById(req, res as Response);

      expect(mockDeleteVendor).toHaveBeenCalledWith(5, {
        userId: 1,
        role: "Admin",
        organizationId: 1,
      });
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith({ message: "Accepted", data: deleted });
    });

    it("should return 400 when the vendor id is not a positive integer", async () => {
      const req = createMockReq({ params: { id: "0" } }) as Request;
      const res = createMockRes();

      await deleteVendorById(req, res as Response);

      expect(mockDeleteVendor).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: "Bad Request", data: "Invalid vendor ID" });
    });

    it("should return 404 when the service returns nothing", async () => {
      mockDeleteVendor.mockResolvedValue(null as any);
      const req = createMockReq({ params: { id: "5" }, role: "Admin" } as any) as Request;
      const res = createMockRes();

      await deleteVendorById(req, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: "Not Found", data: {} });
    });

    it("should return 500 when the service throws", async () => {
      mockDeleteVendor.mockRejectedValue(new Error("DB error"));
      const req = createMockReq({ params: { id: "5" }, role: "Admin" } as any) as Request;
      const res = createMockRes();

      await deleteVendorById(req, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "DB error",
      });
    });
  });
});
