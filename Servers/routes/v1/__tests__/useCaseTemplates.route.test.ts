import request from "supertest";
import express from "express";

// x-role stands in for the token's role claim; no Authorization header is a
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
// authorize("useCase.edit") runs the real permission matrix for built-in roles.
jest.mock("../../../utils/roleMap", () => ({
  getRoleByName: jest.fn(async (_orgId: number | null, name: string) =>
    ["Admin", "Editor", "Reviewer", "Auditor"].includes(name)
      ? { id: 1, name, organizationId: null }
      : undefined,
  ),
}));
jest.mock("../../../database/db", () => ({
  sequelize: { query: jest.fn(async () => []) },
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  logStructured: jest.fn(),
}));

import routes from "../useCaseTemplates.route";
import { USE_CASE_TEMPLATES } from "../../../structures/use-case-templates";

const app = express();
app.use(express.json());
app.use("/api/v1/use-case-templates", routes);

const ROUTE = "/api/v1/use-case-templates";

describe("GET /api/v1/use-case-templates", () => {
  it("answers 401 without a token", async () => {
    expect((await request(app).get(ROUTE)).status).toBe(401);
  });

  it.each(["Reviewer", "Auditor"])(
    "answers 403 to a %s, who cannot create use cases",
    async (role) => {
      const res = await request(app)
        .get(ROUTE)
        .set("Authorization", "Bearer t")
        .set("x-role", role);
      expect(res.status).toBe(403);
    },
  );

  it.each(["Admin", "Editor"])("lists the templates for an %s", async (role) => {
    const res = await request(app).get(ROUTE).set("Authorization", "Bearer t").set("x-role", role);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(USE_CASE_TEMPLATES.length);
  });

  it("answers each template with framework names and risk titles", async () => {
    const res = await request(app).get(ROUTE).set("Authorization", "Bearer t");
    const credit = res.body.data.find((t: { id: string }) => t.id === "credit-scoring");
    expect(credit).toEqual({
      id: "credit-scoring",
      name: "Credit scoring of individuals",
      description: expect.any(String),
      goal: expect.any(String),
      target_industry: "Financial services",
      ai_risk_classification: "High risk",
      risk_classification_reason:
        "Annex III, point 5(b): AI systems used to evaluate the creditworthiness of people or set their credit score.",
      high_risk_roles: ["Deployer"],
      frameworks: [
        { id: 1, name: "EU AI Act" },
        { id: 23, name: "Colorado Artificial Intelligence Act Framework" },
      ],
      likely_risks: expect.arrayContaining([
        { source: "ibm", id: 57, title: "Biased decision outputs" },
      ]),
    });
    for (const template of res.body.data) {
      for (const risk of template.likely_risks) {
        expect(typeof risk.title).toBe("string");
        expect(risk.title.length).toBeGreaterThan(0);
      }
    }
  });

  it("answers the same templates in every organization", async () => {
    const a = await request(app).get(ROUTE).set("Authorization", "Bearer t").set("x-org", "1");
    const b = await request(app).get(ROUTE).set("Authorization", "Bearer t").set("x-org", "2");
    expect(a.body.data).toEqual(b.body.data);
  });
});
