import request from "supertest";
import express from "express";

// x-role / x-org stand in for the token's claims; no Authorization header is a
// 401, as with the real middleware.
jest.mock("../../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: (req: any, res: any, next: any) => {
    if (!req.headers.authorization) return res.status(401).json({ message: "Unauthorized" });
    req.userId = 9;
    req.organizationId = Number(req.headers["x-org"] ?? 42);
    req.role = req.headers["x-role"] ?? "Admin";
    req.t = (key: string) => key;
    next();
  },
}));
jest.mock("../../../utils/roleMap", () => ({
  getRoleByName: jest.fn(async (_orgId: number | null, name: string) =>
    ["Admin", "Editor", "Reviewer", "Auditor"].includes(name)
      ? { id: 1, name, organizationId: null }
      : undefined,
  ),
}));
jest.mock("../../../utils/project.utils", () => ({
  ...jest.requireActual("../../../utils/project.utils"),
  getProjectAccessQuery: jest.fn(async () => "allowed"),
  getProjectReadAccessQuery: jest.fn(async () => "allowed"),
}));
jest.mock("../../../utils/useCaseLinkedEntityRisks.utils", () => ({
  getUseCaseLinkedEntityRisksQuery: jest.fn(),
}));
jest.mock("../../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn(async () => undefined),
  logFailure: jest.fn(async () => undefined),
}));

import routes from "../projects.route";
import { getProjectAccessQuery, getProjectReadAccessQuery } from "../../../utils/project.utils";
import { getUseCaseLinkedEntityRisksQuery } from "../../../utils/useCaseLinkedEntityRisks.utils";

const writeAccessQuery = getProjectAccessQuery as jest.Mock;
const readAccessQuery = getProjectReadAccessQuery as jest.Mock;
const risksQuery = getUseCaseLinkedEntityRisksQuery as jest.Mock;

const app = express();
app.use(express.json());
app.use("/api/v1/projects", routes);

const ROUTE = "/api/v1/projects/12/linked-entity-risks";

const MODEL_RISK = {
  origin_type: "model",
  origin_id: 4,
  origin_name: "Credit scorer",
  risk_id: 3,
  risk_name: "Training data drift",
  risk_level: "High",
  owner_id: 9,
  linked_risks: [{ id: 21, risk_name: "Unfair credit decisions" }],
};
const VENDOR_RISK = {
  origin_type: "vendor",
  origin_id: 8,
  origin_name: "Acme AI",
  risk_id: 3,
  risk_name: "Sub-processor outside the EU",
  risk_level: "Medium risk",
  owner_id: null,
  linked_risks: [],
};

describe("GET /api/v1/projects/:id/linked-entity-risks", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    writeAccessQuery.mockResolvedValue("allowed");
    readAccessQuery.mockResolvedValue("allowed");
  });

  it("answers 401 without a token", async () => {
    expect((await request(app).get(ROUTE)).status).toBe(401);
    expect(risksQuery).not.toHaveBeenCalled();
  });

  it("refuses a caller who cannot read the use case", async () => {
    readAccessQuery.mockResolvedValue("denied");
    const res = await request(app)
      .get(ROUTE)
      .set("Authorization", "Bearer t")
      .set("x-role", "Editor");
    expect(res.status).toBe(403);
    expect(risksQuery).not.toHaveBeenCalled();
  });

  it("applies the read rule, so a read-only role passes", async () => {
    risksQuery.mockResolvedValue([]);
    const res = await request(app)
      .get(ROUTE)
      .set("Authorization", "Bearer t")
      .set("x-role", "Auditor");
    expect(res.status).toBe(200);
    expect(readAccessQuery).toHaveBeenCalled();
    expect(writeAccessQuery).not.toHaveBeenCalled();
  });

  it("refuses an id that is not a positive integer", async () => {
    const res = await request(app)
      .get("/api/v1/projects/abc/linked-entity-risks")
      .set("Authorization", "Bearer t");
    expect(res.status).toBe(400);
    expect(risksQuery).not.toHaveBeenCalled();
  });

  it("returns the count and the risks, for the caller and their organization", async () => {
    risksQuery.mockResolvedValue([MODEL_RISK, VENDOR_RISK]);
    const res = await request(app)
      .get(ROUTE)
      .set("Authorization", "Bearer t")
      .set("x-role", "Editor")
      .set("x-org", "7");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ count: 2, risks: [MODEL_RISK, VENDOR_RISK] });
    expect(risksQuery).toHaveBeenCalledWith(12, 7, { userId: 9, role: "Editor" });
  });

  it("answers 404 for a use case outside the organization", async () => {
    risksQuery.mockResolvedValue(null);
    const res = await request(app).get(ROUTE).set("Authorization", "Bearer t");
    expect(res.status).toBe(404);
  });

  it("answers 500 when the query fails", async () => {
    risksQuery.mockRejectedValue(new Error("db down"));
    const res = await request(app).get(ROUTE).set("Authorization", "Bearer t");
    expect(res.status).toBe(500);
  });
});
