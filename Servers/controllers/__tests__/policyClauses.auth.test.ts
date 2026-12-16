/**
 * The clause routes behind the real authenticateJWT: a request without a
 * valid token never reaches a controller. The middleware answers 400 "Token
 * not found" when there is no token and 401 when the token does not verify.
 */
// Read when the middleware's modules load (the route is required below).
process.env.API_TOKEN_HASH_SECRET ??= "test-api-token-hash-secret";
process.env.JWT_SECRET ??= "test-jwt-secret";

import request from "supertest";
import express from "express";

const reached = jest.fn();
const ok = (status: number) => (_req: unknown, res: express.Response) => {
  reached();
  res.status(status).json({ ok: true });
};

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
// The app's i18n middleware sets req.t before the routers.
app.use((req, _res, next) => {
  req.t = ((key: string) => key) as typeof req.t;
  next();
});
app.use("/api/v1/policies", policiesRoutes);

const routes: Array<[string, (r: ReturnType<typeof request>) => request.Test]> = [
  ["GET /:id/clauses", (r) => r.get("/api/v1/policies/3/clauses")],
  ["POST /:id/clauses", (r) => r.post("/api/v1/policies/3/clauses").send({ text: "x" })],
  ["PUT /:id/clauses/:clauseId", (r) => r.put("/api/v1/policies/3/clauses/1").send({ text: "x" })],
  ["DELETE /:id/clauses/:clauseId", (r) => r.delete("/api/v1/policies/3/clauses/1")],
  ["GET /clause-link-options", (r) => r.get("/api/v1/policies/clause-link-options")],
  ["GET /clause-counts", (r) => r.get("/api/v1/policies/clause-counts")],
];

describe("policy clause routes without a valid token", () => {
  beforeEach(() => reached.mockClear());

  it.each(routes)("%s is 401 with a token that does not verify", async (_name, send) => {
    const res = await send(request(app)).set("Authorization", "Bearer not-a-real-token");
    expect(res.status).toBe(401);
    expect(reached).not.toHaveBeenCalled();
  });

  it.each(routes)("%s is refused without a token", async (_name, send) => {
    const res = await send(request(app));
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("Token not found");
    expect(reached).not.toHaveBeenCalled();
  });
});
