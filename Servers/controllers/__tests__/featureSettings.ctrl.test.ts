import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn<any>(),
  logSuccess: jest.fn<any>().mockResolvedValue(undefined),
  logFailure: jest.fn<any>().mockResolvedValue(undefined),
}));

// Only the database is mocked: the controller runs with the real query helpers.
const mockQuery = jest.fn<(...args: any[]) => Promise<any>>();
const mockTransaction = { id: "own" };
jest.mock("../../database/db", () => ({
  sequelize: {
    query: (...args: any[]) => mockQuery(...args),
    transaction: (work: (t: unknown) => Promise<unknown>) => work(mockTransaction),
  },
}));

import { getFeatureSettings, updateFeatureSettings } from "../featureSettings.ctrl";

const ORG_ID = 2;
const USER_ID = 5;

function createReq(overrides: Record<string, any> = {}): any {
  return {
    userId: USER_ID,
    organizationId: ORG_ID,
    role: "Admin",
    t: (key: string) => key,
    body: {},
    ...overrides,
  };
}

function createRes(): any {
  const res: any = {};
  res.status = jest.fn<any>().mockReturnValue(res);
  res.json = jest.fn<any>().mockReturnValue(res);
  return res;
}

beforeEach(() => {
  mockQuery.mockReset();
});

describe("PATCH /feature-settings: skill_second_approver_required", () => {
  it.each([true, false])("saves %s for the caller's organization only", async (value) => {
    const row = { id: 1, skill_second_approver_required: value };
    mockQuery.mockResolvedValue([[row]]);
    const res = createRes();

    await updateFeatureSettings(
      createReq({ body: { skill_second_approver_required: value } }),
      res,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data).toEqual(row);
    expect(mockQuery).toHaveBeenCalledTimes(2);
    const [[lockSql, lock], [sql, options]] = mockQuery.mock.calls;
    expect(lockSql).toContain("pg_advisory_xact_lock");
    expect(lock).toEqual({
      replacements: { organizationId: ORG_ID },
      transaction: mockTransaction,
    });
    expect(options.transaction).toBe(mockTransaction);
    expect(sql).toContain("skill_second_approver_required = :skill_second_approver_required");
    expect(sql).toContain("WHERE organization_id = :organizationId");
    // The other switches are not in the request, so they are not written.
    expect(sql).not.toContain("lifecycle_enabled");
    expect(sql).not.toContain("audit_ledger_enabled");
    expect(options.replacements).toEqual({
      organizationId: ORG_ID,
      skill_second_approver_required: value,
      updated_by: USER_ID,
    });
  });

  it("creates no row for a super admin without an organization", async () => {
    mockQuery.mockResolvedValue([[]]);
    const req = createReq({
      role: "SuperAdmin",
      organizationId: null,
      body: { skill_second_approver_required: true },
    });
    await updateFeatureSettings(req, createRes());
    expect(mockQuery.mock.calls.map(([sql]) => sql).join()).not.toContain("INSERT");
  });

  it.each(["yes", 1, null])("refuses %j with 400 and writes nothing", async (value) => {
    const res = createRes();
    await updateFeatureSettings(
      createReq({ body: { skill_second_approver_required: value } }),
      res,
    );
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].data).toBe("skill_second_approver_required must be a boolean");
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("refuses an Editor with 403 and writes nothing", async () => {
    const res = createRes();
    await updateFeatureSettings(
      createReq({ role: "Editor", body: { skill_second_approver_required: true } }),
      res,
    );
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("still refuses a request with no known field", async () => {
    const res = createRes();
    await updateFeatureSettings(createReq({ body: { other: true } }), res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].data).toBe("No valid fields to update");
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe("GET /feature-settings", () => {
  it("reports the second approver switch as off when the organization has no row", async () => {
    mockQuery.mockResolvedValue([[]]);
    const res = createRes();
    await getFeatureSettings(createReq(), res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].data.skill_second_approver_required).toBe(false);
  });
});
