import request from "supertest";
import express from "express";

// x-role stands in for the token's claims; no Authorization header is a 401,
// as with the real middleware.
jest.mock("../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: (req: any, res: any, next: any) => {
    if (!req.headers.authorization) return res.status(401).json({ message: "Unauthorized" });
    req.userId = 9;
    req.organizationId = 42;
    req.role = req.headers["x-role"] ?? "Editor";
    req.t = (key: string) => key;
    next();
  },
}));
jest.mock("../../utils/roleMap", () => ({
  getRoleByName: jest.fn(async (_orgId: number | null, name: string) =>
    ["Admin", "Editor", "Reviewer", "Auditor"].includes(name)
      ? { id: 1, name, organizationId: null }
      : undefined,
  ),
}));
jest.mock("../../utils/project.utils", () => ({
  ...jest.requireActual("../../utils/project.utils"),
  getProjectAccessQuery: jest.fn(async () => "allowed"),
  getProjectReadAccessQuery: jest.fn(async () => "allowed"),
}));
jest.mock("../../utils/vendor.utils", () => ({
  ...jest.requireActual("../../utils/vendor.utils"),
  getVendorByProjectIdQuery: jest.fn(async () => []),
}));
jest.mock("../../utils/vendorRisk.utils", () => ({
  ...jest.requireActual("../../utils/vendorRisk.utils"),
  getVendorRisksByProjectIdQuery: jest.fn(async () => []),
}));
jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn(async () => undefined),
  logFailure: jest.fn(async () => undefined),
}));

import vendorRoutes from "../vendor.route";
import vendorRiskRoutes from "../vendorRisk.route";
import { getProjectAccessQuery, getProjectReadAccessQuery } from "../../utils/project.utils";
import { getVendorByProjectIdQuery } from "../../utils/vendor.utils";
import { getVendorRisksByProjectIdQuery } from "../../utils/vendorRisk.utils";

const writeAccessQuery = getProjectAccessQuery as jest.Mock;
const readAccessQuery = getProjectReadAccessQuery as jest.Mock;
const vendorsQuery = getVendorByProjectIdQuery as jest.Mock;
const vendorRisksQuery = getVendorRisksByProjectIdQuery as jest.Mock;

const app = express();
app.use(express.json());
app.use("/api/vendors", vendorRoutes);
app.use("/api/vendorRisks", vendorRiskRoutes);

const get = (url: string) => request(app).get(url).set("Authorization", "Bearer t");

describe.each([
  ["GET /api/vendors/project-id/:id", "/api/vendors/project-id/12", vendorsQuery],
  ["GET /api/vendorRisks/by-projid/:id", "/api/vendorRisks/by-projid/12", vendorRisksQuery],
])("%s", (_name, url, query) => {
  beforeEach(() => {
    jest.clearAllMocks();
    readAccessQuery.mockResolvedValue("allowed");
  });

  it("refuses a request without a token", async () => {
    const res = await request(app).get(url);
    expect(res.status).toBe(401);
    expect(query).not.toHaveBeenCalled();
  });

  it("refuses a user who cannot read the use case", async () => {
    readAccessQuery.mockResolvedValue("denied");
    const res = await get(url);
    expect(res.status).toBe(403);
    expect(query).not.toHaveBeenCalled();
  });

  it("checks the read rule for the use case in the route, as the caller", async () => {
    const res = await get(url).set("x-role", "Auditor");
    expect(res.status).toBe(200);
    expect(readAccessQuery).toHaveBeenCalledWith(12, { userId: 9, role: "Auditor" }, 42);
    expect(writeAccessQuery).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalled();
  });

  it("refuses an id the handler would read differently", async () => {
    const res = await get(url.replace("12", "12abc"));
    expect(res.status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });
});

describe("GET /api/vendorRisks/by-projid/:id with an id that names no use case", () => {
  beforeEach(() => jest.clearAllMocks());

  it("answers an empty list without a use case check or a read", async () => {
    const res = await get("/api/vendorRisks/by-projid/plugin-prefix-2");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(readAccessQuery).not.toHaveBeenCalled();
    expect(vendorRisksQuery).not.toHaveBeenCalled();
  });
});
