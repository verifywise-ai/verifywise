/**
 * /api/v1/super-admin invitation routes: auth (401), the super admin guard (403), the happy path,
 * and that the frozen legacy /api/super-admin router gained no route.
 *
 * Tenant isolation does not apply in the usual sense: these routes are
 * deployment-wide and open only to super admins, who manage every
 * organization; an organization's own Admin is refused (403).
 */
import request from "supertest";
import express from "express";

jest.mock("../../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: (req: any, res: any, next: any) => {
    if (!req.headers.authorization) return res.status(401).json({ message: "Unauthorized" });
    req.userId = 9;
    req.organizationId = req.headers["x-super"] ? null : 42;
    req.role = req.headers["x-super"] ? null : "Admin";
    req.isSuperAdmin = Boolean(req.headers["x-super"]);
    req.t = (key: string) => key;
    next();
  },
}));

const calls: Array<{ handler: string; params: Record<string, string> }> = [];
jest.mock("../../../controllers/superAdmin.ctrl", () => {
  const record = (handler: string) => (req: any, res: any) => {
    calls.push({ handler, params: req.params });
    res.status(200).json({ handler });
  };
  // The legacy router imports every handler; each records its own name.
  return new Proxy({}, { get: (_t, name: string) => record(name) });
});

import v1Routes from "../super-admin.route";
import legacyRoutes from "../../superAdmin.route";

const app = express();
app.use(express.json());
app.use("/api/v1/super-admin", v1Routes);
app.use("/api/super-admin", legacyRoutes);

const routes: [string, (r: request.Agent | any) => request.Test][] = [
  ["DELETE invitation", (r) => r.delete("/api/v1/super-admin/organizations/4/invitations/17")],
  ["POST resend", (r) => r.post("/api/v1/super-admin/organizations/4/invitations/17/resend")],
];

describe("/api/v1/super-admin", () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it.each(routes)("needs a token on %s", async (_label, send) => {
    const res = await send(request(app));
    expect(res.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it.each(routes)("refuses an organization Admin on %s", async (_label, send) => {
    const res = await send(request(app)).set("Authorization", "Bearer t");
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it("revokes and resends for a super admin", async () => {
    await request(app)
      .delete("/api/v1/super-admin/organizations/4/invitations/17")
      .set("Authorization", "Bearer t")
      .set("x-super", "1")
      .expect(200);
    await request(app)
      .post("/api/v1/super-admin/organizations/4/invitations/17/resend")
      .set("Authorization", "Bearer t")
      .set("x-super", "1")
      .expect(200);
    expect(calls).toEqual([
      { handler: "revokeOrgInvitation", params: { id: "4", invitationId: "17" } },
      { handler: "resendOrgInvitation", params: { id: "4", invitationId: "17" } },
    ]);
  });

  it("leaves the frozen legacy router without these routes", async () => {
    const res = await request(app)
      .post("/api/super-admin/organizations/4/invitations/17/resend")
      .set("Authorization", "Bearer t")
      .set("x-super", "1");
    expect(res.status).toBe(404);
    expect(calls).toHaveLength(0);
  });
});
