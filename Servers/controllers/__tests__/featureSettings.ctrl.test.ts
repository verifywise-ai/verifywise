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
    const [written] = sql.split("RETURNING");
    expect(written).not.toContain("lifecycle_enabled");
    expect(written).not.toContain("audit_ledger_enabled");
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

describe("PATCH /feature-settings: turning the audit ledger off", () => {
  const MESSAGE =
    "Switch off the restricted prompt store first: every read of an original prompt is recorded in the audit ledger";
  /** Answers by statement; `store` is the gateway's saved switch, null without its table. */
  const database = (store: boolean | null | Error) =>
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("pg_attribute")) return [{ present: store !== null }];
      if (sql.includes("FROM ai_gateway_guardrail_settings")) {
        if (store instanceof Error) throw store;
        return [{ on: store }];
      }
      return [[{ id: 1, audit_ledger_enabled: false }]];
    });
  const statements = () => mockQuery.mock.calls.map(([sql]) => String(sql));
  const patch = async (body: Record<string, any>) => {
    const res = createRes();
    await updateFeatureSettings(createReq({ body }), res);
    return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
  };

  it("is refused while the raw prompt store is on, with everything else in the request", async () => {
    database(true);

    const answer = await patch({ audit_ledger_enabled: false, lifecycle_enabled: false });

    expect(answer.status).toBe(409);
    expect(answer.body).toEqual({
      message: "Conflict",
      data: MESSAGE,
      code: "raw_prompt_store_on",
    });
    expect(statements().join()).not.toMatch(/UPDATE|INSERT/);
    // Checked under the lock, in the same transaction.
    expect(statements()[0]).toContain("pg_advisory_xact_lock");
    expect(mockQuery.mock.calls.every(([, o]) => o.transaction === mockTransaction)).toBe(true);
  });

  it("is refused when the store's state cannot be read", async () => {
    database(new Error("relation is locked"));

    const answer = await patch({ audit_ledger_enabled: false });

    expect(answer.status).toBe(503);
    expect(answer.body.code).toBe("raw_prompt_store_unknown");
    expect(JSON.stringify(answer.body)).not.toContain("relation is locked");
    expect(statements().join()).not.toMatch(/UPDATE|INSERT/);
  });

  it.each([false, null])("works while the store is off or does not exist (%s)", async (store) => {
    database(store);
    expect((await patch({ audit_ledger_enabled: false })).status).toBe(200);
    expect(statements().join()).toContain("audit_ledger_enabled = :audit_ledger_enabled");
  });

  it.each([{ audit_ledger_enabled: true }, { lifecycle_enabled: false }])(
    "is the only change that asks for the store: %j",
    async (body) => {
      database(true);
      expect((await patch(body)).status).toBe(200);
      expect(statements().join()).not.toContain("ai_gateway_guardrail_settings");
    },
  );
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
