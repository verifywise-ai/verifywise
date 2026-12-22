import { beforeEach, describe, it, expect, jest } from "@jest/globals";
import express from "express";
import request from "supertest";

jest.mock("../../../controllers/assessment.ctrl", () => ({
  getAllAssessments: jest.fn((_req: any, res: any) =>
    res.status(200).json([{ id: 1, name: "Assessment A" }]),
  ),
  getAnswers: jest.fn((_req: any, res: any) => res.status(200).json({ answers: [] })),
  getAssessmentById: jest.fn((_req: any, res: any) =>
    res.status(200).json({ id: 1, name: "Assessment A" }),
  ),
  getAssessmentByProjectId: jest.fn((_req: any, res: any) =>
    res.status(200).json({ id: 1, projectId: 1 }),
  ),
  createAssessment: jest.fn((_req: any, res: any) =>
    res.status(201).json({ id: 1, name: "Assessment A" }),
  ),
  updateAssessmentById: jest.fn((_req: any, res: any) =>
    res.status(200).json({ id: 1, name: "Assessment A" }),
  ),
  deleteAssessmentById: jest.fn((_req: any, res: any) =>
    res.status(200).json({ id: 1, name: "Assessment A" }),
  ),
}));

jest.mock("../../../middleware/auth.middleware", () =>
  jest.fn((_req: any, _res: any, next: any) => next()),
);

// Stand-ins for the permission and use case guards: a request refused by a
// guard never reaches its handler. Headers pick the refusal.
jest.mock("../../../middleware/accessControl.middleware", () =>
  jest.fn(
    () => (req: any, res: any, next: any) =>
      req.headers["x-role"] === "Auditor" ? res.status(403).json({}) : next(),
  ),
);
jest.mock("../../../middleware/projectAccess.middleware", () => ({
  requireProjectAccess: jest.fn(
    () => (req: any, res: any, next: any) =>
      req.headers["x-deny-target"] ? res.status(403).json({}) : next(),
  ),
  requireUseCaseAccessVia: jest.fn(
    () => (req: any, res: any, next: any) =>
      req.headers["x-deny-current"] ? res.status(403).json({}) : next(),
  ),
}));
jest.mock("../../../utils/useCaseOfChild.utils", () => ({
  useCaseOfAssessment: jest.fn(),
}));

import assessmentRoutes from "../../assessment.route";
import authorize from "../../../middleware/accessControl.middleware";
import {
  requireProjectAccess,
  requireUseCaseAccessVia,
} from "../../../middleware/projectAccess.middleware";
import { useCaseOfAssessment } from "../../../utils/useCaseOfChild.utils";
import {
  createAssessment,
  updateAssessmentById,
  deleteAssessmentById,
} from "../../../controllers/assessment.ctrl";

function createAssessmentTestApp(): express.Application {
  const app = express();
  app.use(express.json());
  app.use("/api/assessments", assessmentRoutes);
  return app;
}

describe("GET /api/assessments", () => {
  it("should return 200 with assessment list", async () => {
    const app = createAssessmentTestApp();
    const res = await request(app).get("/api/assessments");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
});

describe("GET /api/assessments/:id", () => {
  it("should return 200 with assessment data", async () => {
    const app = createAssessmentTestApp();
    const res = await request(app).get("/api/assessments/1");

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("id");
  });
});

describe("GET /api/assessments/getAnswers/:id", () => {
  it("should return 200 with answers", async () => {
    const app = createAssessmentTestApp();
    const res = await request(app).get("/api/assessments/getAnswers/1");

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("answers");
  });
});

describe("GET /api/assessments/project/byid/:id", () => {
  it("should return 200 with project assessment", async () => {
    const app = createAssessmentTestApp();
    const res = await request(app).get("/api/assessments/project/byid/1");

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("projectId");
  });
});

describe("assessment write guards", () => {
  // Only the handlers: the guard factories' calls were recorded at load time.
  beforeEach(() => {
    for (const handler of [createAssessment, updateAssessmentById, deleteAssessmentById]) {
      (handler as unknown as jest.Mock).mockClear();
    }
  });

  it("mounts useCase.edit and the use case guards on the write routes", () => {
    // Recorded when the router module was loaded.
    expect(authorize).toHaveBeenCalledWith("useCase.edit");
    expect((authorize as unknown as jest.Mock).mock.calls).toHaveLength(3);
    expect(requireProjectAccess).toHaveBeenCalledWith("project_id", "body");
    expect((requireProjectAccess as unknown as jest.Mock).mock.calls).toHaveLength(2);
    expect(requireUseCaseAccessVia).toHaveBeenCalledWith(useCaseOfAssessment);
    expect((requireUseCaseAccessVia as unknown as jest.Mock).mock.calls).toHaveLength(2);
  });

  it.each([
    ["post", "/api/assessments", createAssessment],
    ["put", "/api/assessments/1", updateAssessmentById],
    ["delete", "/api/assessments/1", deleteAssessmentById],
  ] as const)("refuses %s for a role without useCase.edit", async (method, path, handler) => {
    const app = createAssessmentTestApp();
    const res = await request(app)[method](path).set("x-role", "Auditor").send({ project_id: 1 });
    expect(res.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it("refuses PUT without access to the assessment's current use case", async () => {
    const app = createAssessmentTestApp();
    const res = await request(app)
      .put("/api/assessments/1")
      .set("x-deny-current", "1")
      .send({ project_id: 1 });
    expect(res.status).toBe(403);
    expect(updateAssessmentById).not.toHaveBeenCalled();
  });

  it("refuses PUT and POST without access to the target use case", async () => {
    const app = createAssessmentTestApp();
    const put = await request(app)
      .put("/api/assessments/1")
      .set("x-deny-target", "1")
      .send({ project_id: 2 });
    const post = await request(app)
      .post("/api/assessments")
      .set("x-deny-target", "1")
      .send({ project_id: 2 });
    expect(put.status).toBe(403);
    expect(post.status).toBe(403);
    expect(updateAssessmentById).not.toHaveBeenCalled();
    expect(createAssessment).not.toHaveBeenCalled();
  });

  it("refuses DELETE without access to the assessment's use case", async () => {
    const app = createAssessmentTestApp();
    const res = await request(app).delete("/api/assessments/1").set("x-deny-current", "1");
    expect(res.status).toBe(403);
    expect(deleteAssessmentById).not.toHaveBeenCalled();
  });

  it("lets an allowed write through to its handler", async () => {
    const app = createAssessmentTestApp();
    const res = await request(app).put("/api/assessments/1").send({ project_id: 1 });
    expect(res.status).toBe(200);
    expect(updateAssessmentById).toHaveBeenCalled();
  });
});
