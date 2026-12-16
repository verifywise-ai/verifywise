import { describe, it, expect, beforeEach } from "@jest/globals";

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn() },
}));

import {
  buildEuSubControlRows,
  deriveControlStatus,
  findUsersNotInOrganization,
  getVisibleEuCategoryIdsForProject,
} from "../eu.utils";
import { sequelize } from "../../database/db";
import { STATUSES_COMPLIANCE } from "../../types/status.type";

const mockQuery = sequelize.query as jest.MockedFunction<typeof sequelize.query>;

describe("deriveControlStatus", () => {
  it("returns Waiting when there are no subcontrols", () => {
    expect(deriveControlStatus([])).toBe("Waiting");
  });

  it("returns Waiting when every subcontrol is Waiting or null", () => {
    expect(deriveControlStatus(["Waiting", "Waiting"])).toBe("Waiting");
    expect(deriveControlStatus([null, null])).toBe("Waiting");
    expect(deriveControlStatus(["Waiting", null, undefined])).toBe("Waiting");
  });

  it("returns Done only when every subcontrol is Done", () => {
    expect(deriveControlStatus(["Done", "Done"])).toBe("Done");
    expect(deriveControlStatus(["Done"])).toBe("Done");
  });

  it("returns In progress when a subcontrol is mid-flight", () => {
    expect(deriveControlStatus(["In progress"])).toBe("In progress");
    expect(deriveControlStatus(["Waiting", "Done"])).toBe("In progress");
    expect(deriveControlStatus(["In progress", "Waiting"])).toBe("In progress");
    expect(deriveControlStatus([null, "Done"])).toBe("In progress");
    expect(deriveControlStatus(["In progress", "Done", "Waiting"])).toBe("In progress");
  });
});

describe("findUsersNotInOrganization", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it("returns empty when no candidate ids are provided", async () => {
    expect(await findUsersNotInOrganization([], 1)).toEqual([]);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("filters out non-positive and non-integer ids before querying", async () => {
    expect(await findUsersNotInOrganization([0, -1, NaN as unknown as number], 1)).toEqual([]);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("returns ids that are not in the organization", async () => {
    mockQuery.mockResolvedValueOnce([{ id: 5 }] as any);
    const missing = await findUsersNotInOrganization([5, 7], 1);
    expect(missing).toEqual([7]);
  });

  it("dedupes candidate ids", async () => {
    mockQuery.mockResolvedValueOnce([{ id: 5 }] as any);
    const missing = await findUsersNotInOrganization([5, 5, 5], 1);
    expect(missing).toEqual([]);
  });
});

describe("buildEuSubControlRows", () => {
  const DEMO_OWNER = 42;
  const base = {
    organizationId: 1,
    enable_ai_data_insertion: false,
    is_mock_data: false,
    isDemo: false,
  };

  it("builds one row per struct subcontrol, in struct order, under the control", () => {
    const rows = buildEuSubControlRows([11, 12], [], 3, base);

    expect(rows.map((r) => r.subcontrol_meta_id)).toEqual([11, 12]);
    expect(rows.every((r) => r.control_id === 3 && r.organization_id === 1)).toBe(true);
  });

  it("walks statuses in order from the offset and marks rows as demo", () => {
    const rows = buildEuSubControlRows([1, 2, 3], [], 3, {
      ...base,
      is_mock_data: true,
      isDemo: true,
      demoOwner: DEMO_OWNER,
      statusOffset: 1,
    });

    expect(rows[0]).toMatchObject({
      status: STATUSES_COMPLIANCE[1],
      owner: DEMO_OWNER,
      is_demo: true,
    });
    expect(rows[1]).toMatchObject({ status: STATUSES_COMPLIANCE[2] });
    expect(rows[2]).toMatchObject({ status: STATUSES_COMPLIANCE[0] });
  });

  it("leaves owner unset and starts at 'Waiting' for a real project", () => {
    const rows = buildEuSubControlRows([1, 2], [], 3, { ...base, demoOwner: DEMO_OWNER });

    for (const row of rows) {
      expect(row).toMatchObject({ status: "Waiting", owner: null, due_date: null, is_demo: false });
    }
  });

  it("falls back to null demo text beyond the demo array", () => {
    const rows = buildEuSubControlRows([1, 2], [{ implementation_details: "first" }], 3, {
      ...base,
      enable_ai_data_insertion: true,
      is_mock_data: true,
      isDemo: true,
      demoOwner: DEMO_OWNER,
    });

    expect(rows[0]).toMatchObject({ implementation_details: "first" });
    expect(rows[1]).toMatchObject({ implementation_details: null });
  });
});

describe("getVisibleEuCategoryIdsForProject role filter", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  const projectRead = () => mockQuery.mock.calls[0] as unknown as [string, any];
  const categoriesRead = () => mockQuery.mock.calls[1] as unknown as [string, any];

  it("reads the role list, not the removed single-role column", async () => {
    mockQuery.mockResolvedValueOnce([[{ roles: ["Provider"], tier: "High risk" }], 0] as any);
    mockQuery.mockResolvedValueOnce([[{ id: 3 }], 0] as any);
    await getVisibleEuCategoryIdsForProject(10, 1);
    expect(projectRead()[0]).toContain("p.high_risk_roles AS roles");
    expect(projectRead()[0]).not.toContain("type_of_high_risk_role");
  });

  it("matches a role-filtered category for any of the use case's roles", async () => {
    mockQuery.mockResolvedValueOnce([
      [{ roles: ["Deployer", "Provider"], tier: "High risk" }],
      0,
    ] as any);
    mockQuery.mockResolvedValueOnce([[{ id: 3 }, { id: 7 }], 0] as any);
    await expect(getVisibleEuCategoryIdsForProject(10, 1)).resolves.toEqual([3, 7]);
    const [sql, opts] = categoriesRead();
    expect(sql).toContain("r.name = ANY(ARRAY[:roles]::text[])");
    expect(opts.replacements).toMatchObject({
      tier: "High risk",
      applyRoleFilter: true,
      roles: ["Provider", "Deployer"],
    });
  });

  it("never binds an empty list: no roles matches no role-filtered category", async () => {
    mockQuery.mockResolvedValueOnce([[{ roles: [], tier: "High risk" }], 0] as any);
    mockQuery.mockResolvedValueOnce([[{ id: 3 }], 0] as any);
    await getVisibleEuCategoryIdsForProject(10, 1);
    const [sql, opts] = categoriesRead();
    expect(sql).toContain("r.name = ANY('{}'::text[])");
    expect(opts.replacements).not.toHaveProperty("roles");
  });
});
