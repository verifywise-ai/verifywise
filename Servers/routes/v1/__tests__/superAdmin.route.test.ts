/**
 * /api/v1/super-admin: authentication (401), the super admin gate (403) and
 * the happy path, with the real superAdminOnly middleware and controller.
 *
 * No tenant isolation case: these routes are deployment-level and carry no
 * organization. The caller's organization is never read, and a super admin
 * acts on users in any organization by design (tenant-isolation.md,
 * SuperAdmin exception); the only cross-account guards are the ones tested
 * here and in the service (own account, other super admins).
 */
import request from "supertest";
import express from "express";

jest.mock("../../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: (req: any, res: any, next: any) => {
    if (!req.headers.authorization) return res.status(401).json({ message: "Unauthorized" });
    req.userId = Number(req.headers["x-user"] ?? 1);
    req.organizationId = 42;
    req.isSuperAdmin = req.headers["x-super-admin"] === "true";
    req.t = (key: string) => key;
    next();
  },
}));
jest.mock("../../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));
jest.mock("../../../controllers/vwmailer.ctrl", () => ({ invite: jest.fn() }));
jest.mock("../../../services/superAdmin.service", () => ({
  createOrganizationWithUser: jest.fn(),
  createPasswordResetLink: jest.fn(),
  createUserInOrganization: jest.fn(),
  deleteOrganization: jest.fn(),
  removeUserById: jest.fn(),
  removeUserFromOrganization: jest.fn(),
  updateOrganization: jest.fn(),
  updateUserDetails: jest.fn(),
}));
jest.mock("../../../utils/passwordReset.utils", () => ({
  sendPasswordResetEmail: jest.fn(async () => ({ id: "msg" })),
}));
jest.mock("../../../utils/userPreference.utils", () => ({
  getUserLanguage: jest.fn(async () => "en"),
}));

import routes from "../super-admin.route";
import { createPasswordResetLink } from "../../../services/superAdmin.service";

const mockCreate = createPasswordResetLink as jest.Mock;

const app = express();
app.use(express.json());
app.use("/api/v1/super-admin", routes);

const URL = "/api/v1/super-admin/users/9/reset-link";

describe("/api/v1/super-admin", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreate.mockResolvedValue({
      link: "https://vw.example.com/set-new-password?token=t",
      expiresAt: new Date("2026-12-06T10:00:00.000Z"),
      email: "ada@example.com",
      name: "Ada",
    });
  });

  it("answers 401 without a token", async () => {
    expect((await request(app).post(URL)).status).toBe(401);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("answers 403 for a signed-in user who is not a super admin", async () => {
    const res = await request(app).post(URL).set("Authorization", "Bearer t");
    expect(res.status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("creates the link for a super admin", async () => {
    const res = await request(app)
      .post(URL)
      .set("Authorization", "Bearer t")
      .set("x-super-admin", "true")
      .set("x-user", "1");

    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({
      link: "https://vw.example.com/set-new-password?token=t",
      expiresAt: "2026-12-06T10:00:00.000Z",
      emailed: true,
    });
    expect(mockCreate).toHaveBeenCalledWith(9, 1, expect.any(Function));
  });

  it("is not served on the legacy /api/super-admin path", async () => {
    const legacy = (await import("../../superAdmin.route")).default;
    const legacyApp = express();
    legacyApp.use("/api/super-admin", legacy);
    const res = await request(legacyApp)
      .post("/api/super-admin/users/9/reset-link")
      .set("Authorization", "Bearer t")
      .set("x-super-admin", "true");
    expect(res.status).toBe(404);
  });
});
