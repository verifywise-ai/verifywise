import { describe, it, expect, jest } from "@jest/globals";
import express from "express";
import request from "supertest";

jest.mock("../../../controllers/user.ctrl", () => ({
  checkUserExists: jest.fn((_req: any, res: any) => res.status(200).json({ exists: true })),
  createNewUser: jest.fn((_req: any, res: any) => res.status(201).json({ id: 1 })),
  acceptInvitationAsExistingUser: jest.fn((_req: any, res: any) =>
    res.status(202).json({ token: "jwt" }),
  ),
  deleteUserById: jest.fn((_req: any, res: any) => res.status(204).send()),
  getAllUsers: jest.fn((_req: any, res: any) =>
    res.status(200).json([{ id: 1, email: "a@b.com" }]),
  ),
  getUserById: jest.fn((_req: any, res: any) => res.status(200).json({ id: 1, email: "a@b.com" })),
  loginUser: jest.fn((_req: any, res: any) => res.status(200).json({ token: "jwt" })),
  selectLoginOrganization: jest.fn((_req: any, res: any) => res.status(202).json({ token: "jwt" })),
  verifyLoginMfa: jest.fn((_req: any, res: any) => res.status(202).json({ token: "jwt" })),
  startMfaSetup: jest.fn((_req: any, res: any) => res.status(200).json({ secret: "s" })),
  confirmMfaSetup: jest.fn((_req: any, res: any) => res.status(202).json({ token: "jwt" })),
  loginUserWithMicrosoft: jest.fn((_req: any, res: any) => res.status(200).json({ token: "jwt" })),
  loginUserWithOidc: jest.fn((_req: any, res: any) => res.status(200).json({ token: "jwt" })),
  updateUserById: jest.fn((_req: any, res: any) => res.status(200).json({ updated: true })),
  calculateProgress: jest.fn((_req: any, res: any) => res.status(200).json({ progress: 50 })),
  ChangePassword: jest.fn((_req: any, res: any) => res.status(200).json({ changed: true })),
  refreshAccessToken: jest.fn((_req: any, res: any) => res.status(200).json({ token: "new" })),
  uploadUserProfilePhoto: jest.fn((_req: any, res: any) =>
    res.status(200).json({ uploaded: true }),
  ),
  getUserProfilePhoto: jest.fn((_req: any, res: any) => res.status(200).json({ photo: "base64" })),
  deleteUserProfilePhoto: jest.fn((_req: any, res: any) => res.status(204).send()),
  resetPassword: jest.fn((_req: any, res: any) => res.status(200).json({ reset: true })),
  logoutUser: jest.fn((_req: any, res: any) => res.status(200).json({ message: "Logged out" })),
  getPreferencesForCurrentUser: jest.fn((_req: any, res: any) =>
    res.status(200).json({ date_format: "DD-MM-YYYY", language: "en" }),
  ),
  patchPreferencesForCurrentUser: jest.fn((_req: any, res: any) =>
    res.status(200).json({ date_format: "MM-DD-YYYY", language: "de" }),
  ),
}));

jest.mock("../../../controllers/mfa.ctrl", () => ({
  getMfaStatusHandler: jest.fn((_req: any, res: any) => res.status(200).json({ enabled: false })),
  enrollMfaHandler: jest.fn((_req: any, res: any) => res.status(200).json({ secret: "s" })),
  confirmMfaEnrollmentHandler: jest.fn((_req: any, res: any) =>
    res.status(200).json({ recoveryCodes: [] }),
  ),
  disableMfaHandler: jest.fn((_req: any, res: any) => res.status(200).json({ message: "ok" })),
  rotateRecoveryCodesHandler: jest.fn((_req: any, res: any) =>
    res.status(200).json({ recoveryCodes: [] }),
  ),
}));

jest.mock("../../../middleware/auth.middleware", () =>
  jest.fn((_req: any, _res: any, next: any) => next()),
);

jest.mock("../../../middleware/register.middleware", () =>
  jest.fn((_req: any, _res: any, next: any) => next()),
);

jest.mock("../../../middleware/selfOnly.middleware", () => ({
  selfOnly: jest.fn((_req: any, _res: any, next: any) => next()),
}));

jest.mock("../../../middleware/accessControl.middleware", () => ({
  __esModule: true,
  default: jest.fn(() => (_req: any, _res: any, next: any) => next()),
}));

// Every limiter this router mounts must be stubbed here. They all now come from
// rateLimit.middleware (loginLimiter used to be declared inline in user.route.ts and
// was covered by an express-rate-limit mock), so a limiter missing from this list
// mounts `undefined` and the whole suite fails to load.
jest.mock("../../../middleware/rateLimit.middleware", () => ({
  authLimiter: jest.fn((_req: any, _res: any, next: any) => next()),
  loginLimiter: jest.fn((_req: any, _res: any, next: any) => next()),
  tokenRefreshLimiter: jest.fn((_req: any, _res: any, next: any) => next()),
}));

import userRoutes from "../../user.route";

function createUserTestApp(): express.Application {
  const app = express();
  app.use(express.json());
  app.use("/api/users", userRoutes);
  return app;
}

describe("GET /api/users", () => {
  it("should return 200 with user list", async () => {
    const app = createUserTestApp();
    const res = await request(app).get("/api/users");

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
});

describe("GET /api/users/:id", () => {
  it("should return 200 with user data", async () => {
    const app = createUserTestApp();
    const res = await request(app).get("/api/users/1");

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("id");
  });
});

describe("POST /api/users/login", () => {
  it("should return 200 with token on valid credentials", async () => {
    const app = createUserTestApp();
    const res = await request(app)
      .post("/api/users/login")
      .send({ email: "a@b.com", password: "pass" });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("token");
  });
});

describe("MFA routes", () => {
  it("wires the login MFA and authenticated MFA endpoints", async () => {
    const app = createUserTestApp();
    expect((await request(app).post("/api/users/login/mfa").send({})).status).toBe(202);
    expect((await request(app).post("/api/users/login/mfa-setup/enroll").send({})).status).toBe(
      200,
    );
    expect((await request(app).post("/api/users/login/mfa-setup/verify").send({})).status).toBe(
      202,
    );
    expect((await request(app).get("/api/users/mfa/status")).status).toBe(200);
    expect((await request(app).post("/api/users/mfa/enroll").send({})).status).toBe(200);
    expect((await request(app).post("/api/users/mfa/verify").send({})).status).toBe(200);
    expect((await request(app).post("/api/users/mfa/disable").send({})).status).toBe(200);
    expect((await request(app).post("/api/users/mfa/recovery-codes").send({})).status).toBe(200);
  });
});

describe("POST /api/users/register", () => {
  it("should return 201 when registration is valid", async () => {
    const app = createUserTestApp();
    const res = await request(app)
      .post("/api/users/register")
      .send({ email: "new@b.com", password: "pass" });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty("id");
  });
});

describe("PATCH /api/users/:id", () => {
  it("should return 200", async () => {
    const app = createUserTestApp();
    const res = await request(app).patch("/api/users/1").send({ name: "Updated" });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("updated");
  });
});

describe("DELETE /api/users/:id", () => {
  it("should return 204", async () => {
    const app = createUserTestApp();
    const res = await request(app).delete("/api/users/1");

    expect(res.status).toBe(204);
  });
});

describe("POST /api/users/logout", () => {
  it("should return 200", async () => {
    const app = createUserTestApp();
    const res = await request(app).post("/api/users/logout");

    expect(res.status).toBe(200);
  });
});

describe("GET /api/users/me/preferences", () => {
  it("should return 200 with current user preferences", async () => {
    const app = createUserTestApp();
    const res = await request(app).get("/api/users/me/preferences");

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("date_format");
    expect(res.body).toHaveProperty("language");
  });
});

describe("PATCH /api/users/me/preferences", () => {
  it("should return 200 when preferences are upserted", async () => {
    const app = createUserTestApp();
    const res = await request(app)
      .patch("/api/users/me/preferences")
      .send({ date_format: "MM-DD-YYYY", language: "de" });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("date_format");
    expect(res.body).toHaveProperty("language");
  });
});
