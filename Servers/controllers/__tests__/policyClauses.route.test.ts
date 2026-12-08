import request from "supertest";
import express from "express";
import { BUILTIN_ROLE_PERMISSIONS } from "../../config/rolePermissions.config";

// Back the route guard with the real static built-in matrix (no DB), so these
// tests assert the clause routes follow the policy update's permission.
jest.mock("../../utils/rolePermissions.utils", () => {
  const roleHasPermission = async (_orgId: number | null, role: string, key: string) =>
    BUILTIN_ROLE_PERMISSIONS[role]?.has(key as never) ?? false;
  return {
    roleHasPermission,
    requestHasPermission: async (req: any, key: string) =>
      roleHasPermission(req.organizationId ?? null, req.role, key),
  };
});

jest.mock("../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: (req: any, _res: any, next: any) => {
    req.userId = 9;
    req.organizationId = 42;
    req.role = req.headers["x-test-role"] || "Editor";
    req.t = (key: string) => key;
    next();
  },
}));

const ok = (status: number) => (_req: any, res: any) => res.status(status).json({ ok: true });

jest.mock("../policyClauses.ctrl", () => ({
  getPolicyClauses: ok(200),
  createPolicyClause: ok(201),
  updatePolicyClause: ok(200),
  deletePolicyClause: ok(200),
  getPolicyClauseLinkOptions: ok(200),
  getPolicyClauseCounts: ok(200),
}));
jest.mock("../policyApproval.ctrl", () => ({
  submitPolicyForApproval: ok(201),
  approvePolicyDirectly: ok(200),
  getPolicyApprovalState: ok(200),
  getPolicyFolderCounts: ok(200),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const policiesRoutes = require("../../routes/v1/policies.route").default;

const app = express();
app.use(express.json());
app.use("/api/v1/policies", policiesRoutes);

const editOnly: Array<[string, (r: ReturnType<typeof request>) => request.Test]> = [
  ["POST /:id/clauses", (r) => r.post("/api/v1/policies/3/clauses").send({ text: "x" })],
  ["PUT /:id/clauses/:clauseId", (r) => r.put("/api/v1/policies/3/clauses/1").send({ text: "x" })],
  ["DELETE /:id/clauses/:clauseId", (r) => r.delete("/api/v1/policies/3/clauses/1")],
  ["GET /clause-link-options", (r) => r.get("/api/v1/policies/clause-link-options")],
];

describe("policy clause route guards", () => {
  describe.each(["Reviewer", "Auditor"])("%s (no policy.edit)", (role) => {
    it.each(editOnly)("is refused on %s", async (_label, send) => {
      const res = await send(request(app)).set("x-test-role", role);
      expect(res.status).toBe(403);
      expect(res.body.data).toBe("Access denied");
    });
  });

  describe.each(["Admin", "Editor"])("%s (policy.edit)", (role) => {
    it.each(editOnly)("is allowed on %s", async (_label, send) => {
      const res = await send(request(app)).set("x-test-role", role);
      expect([200, 201]).toContain(res.status);
    });
  });

  it.each(["/api/v1/policies/3/clauses", "/api/v1/policies/clause-counts"])(
    "leaves %s open to an Auditor, like reading the policy",
    async (path) => {
      const res = await request(app).get(path).set("x-test-role", "Auditor");
      expect(res.status).toBe(200);
    },
  );
});
