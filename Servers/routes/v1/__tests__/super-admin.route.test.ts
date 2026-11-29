import request from "supertest";
import express from "express";

jest.mock("../../../middleware/auth.middleware", () => ({
  __esModule: true,
  default: (req: any, res: any, next: any) => {
    if (!req.headers.authorization) return res.status(401).json({ message: "Unauthorized" });
    req.userId = 7;
    req.isSuperAdmin = req.headers["x-super-admin"] === "yes";
    req.organizationId = req.headers["x-org"] ? Number(req.headers["x-org"]) : undefined;
    req.t = (key: string, vars?: Record<string, unknown>) =>
      vars ? key.replace(/\{(\w+)\}/g, (_m, k) => String(vars[k])) : key;
    next();
  },
}));
jest.mock("../../../utils/superAdminActivity.utils", () => ({
  listSuperAdminActivityQuery: jest.fn(),
  listSuperAdminActivityActorsQuery: jest.fn(),
}));

import routes from "../super-admin.route";
import {
  listSuperAdminActivityActorsQuery,
  listSuperAdminActivityQuery,
} from "../../../utils/superAdminActivity.utils";

const app = express();
app.use("/api/v1/super-admin", routes);

const BASE = "/api/v1/super-admin/activity";
const superAdmin = { Authorization: "Bearer t", "x-super-admin": "yes" };
const list = listSuperAdminActivityQuery as jest.Mock;

const ROW = {
  id: "12",
  created_at: "2026-11-29T10:00:00.000Z",
  actor_user_id: 7,
  actor_email: "root@acme.com",
  actor_name: "Root User",
  action: "user.update",
  target_type: "user",
  target_id: 9,
  target_label: "Jane Doe <jane@acme.com>",
  target_organization_id: 2,
  target_organization_name: "Acme",
  details: { changes: { role: { from: "Editor", to: "Admin" } } },
  channel: "console",
};

// No tenant-isolation case: the activity log is deployment-wide (no
// organization_id; docs/technical/security/tenant-isolation.md §2.3) and only a
// super admin may read it, which the 403 case below covers for an
// organization Admin too.
describe("GET /api/v1/super-admin/activity", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    list.mockResolvedValue({ rows: [ROW], total: 41 });
    (listSuperAdminActivityActorsQuery as jest.Mock).mockResolvedValue([
      { actor_user_id: 7, actor_email: "root@acme.com", actor_name: "Root User" },
    ]);
  });

  it("answers 401 without a token", async () => {
    expect((await request(app).get(BASE)).status).toBe(401);
    expect(list).not.toHaveBeenCalled();
  });

  it("answers 403 to anyone who is not a super admin, an organization Admin included", async () => {
    const res = await request(app)
      .get(BASE)
      .set({ Authorization: "Bearer t", "x-super-admin": "no", "x-org": "2" });
    expect(res.status).toBe(403);
    expect(list).not.toHaveBeenCalled();
  });

  it("returns the first page newest first with readable fields and the actors", async () => {
    const res = await request(app).get(BASE).set(superAdmin);
    expect(res.status).toBe(200);
    expect(list).toHaveBeenCalledWith({
      action: undefined,
      actorUserId: undefined,
      limit: 25,
      offset: 0,
    });
    expect(res.body.data).toEqual({
      entries: [
        {
          id: 12,
          createdAt: "2026-11-29T10:00:00.000Z",
          action: "user.update",
          channel: "console",
          actor: { userId: 7, name: "Root User", email: "root@acme.com" },
          target: { type: "user", id: 9, label: "Jane Doe <jane@acme.com>" },
          organization: { id: 2, name: "Acme" },
          details: { changes: { role: { from: "Editor", to: "Admin" } } },
        },
      ],
      total: 41,
      page: 1,
      pageSize: 25,
      actors: [{ userId: 7, name: "Root User", email: "root@acme.com" }],
    });
  });

  it("an entry with no organization has organization null", async () => {
    list.mockResolvedValue({
      rows: [{ ...ROW, target_organization_id: null, target_organization_name: null }],
      total: 1,
    });
    const res = await request(app).get(BASE).set(superAdmin);
    expect(res.body.data.entries[0].organization).toBeNull();
  });

  it("passes the action and actor filters and pages by offset", async () => {
    const res = await request(app)
      .get(`${BASE}?action=user.update&actorUserId=7&page=3&pageSize=10`)
      .set(superAdmin);
    expect(res.status).toBe(200);
    expect(list).toHaveBeenCalledWith({
      action: "user.update",
      actorUserId: 7,
      limit: 10,
      offset: 20,
    });
    expect(res.body.data).toMatchObject({ page: 3, pageSize: 10, total: 41 });
  });

  it("accepts the last allowed page", async () => {
    const res = await request(app).get(`${BASE}?page=10000&pageSize=100`).set(superAdmin);
    expect(res.status).toBe(200);
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ limit: 100, offset: 999_900 }));
  });

  it.each([
    ["page=0", "Invalid page"],
    ["page=abc", "Invalid page"],
    ["page=1e20", "Invalid page"],
    ["page=10001", "Invalid page"],
    ["pageSize=0", "Page size must be between 1 and 100"],
    ["pageSize=101", "Page size must be between 1 and 100"],
    ["actorUserId=-1", "Invalid user id"],
    ["action=DROP%20TABLE", "Invalid action"],
    [`action=${"a".repeat(65)}`, "Invalid action"],
  ])("answers 400 for %s", async (query, message) => {
    const res = await request(app).get(`${BASE}?${query}`).set(superAdmin);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(message);
    expect(list).not.toHaveBeenCalled();
  });

  it("answers 500 when the query fails", async () => {
    list.mockRejectedValue(new Error("db down"));
    expect((await request(app).get(BASE).set(superAdmin)).status).toBe(500);
  });
});
