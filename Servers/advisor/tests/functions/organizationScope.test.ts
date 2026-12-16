import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../database/db", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../../../utils/frameworkProgress.utils", () => ({ frameworkProgress: jest.fn() }));
jest.mock("../../../utils/role.utils", () => ({
  getAllRolesQuery: jest.fn(),
  getAllRolesForOrganizationQuery: jest.fn(),
}));

import { sequelize } from "../../../database/db";
import { getAllRolesForOrganizationQuery, getAllRolesQuery } from "../../../utils/role.utils";
import { frameworkProgress } from "../../../utils/frameworkProgress.utils";
import { availableComplianceTools } from "../../functions/complianceFunctions";
import { availableAdminTools } from "../../functions/adminFunctions";

const query = sequelize.query as unknown as jest.Mock<(...args: any[]) => Promise<any>>;
const scopedRoles = getAllRolesForOrganizationQuery as unknown as jest.Mock<
  (organizationId: number | null) => Promise<any[]>
>;

const progress = frameworkProgress as unknown as jest.Mock<(...args: any[]) => any>;

const ORG = 7;

describe("Advisor tools stay inside the caller's organization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("get_project_compliance_progress counts each framework of the use case in the caller's organization", async () => {
    const eu = { project_framework_id: 100, framework_id: 1, framework_name: "EU AI Act" };
    const iso = { project_framework_id: 101, framework_id: 2, framework_name: "ISO 42001" };
    query.mockResolvedValue([eu, iso]);
    progress
      .mockResolvedValueOnce({ controls: { total: 30, done: 10, percent: 33 } })
      .mockResolvedValueOnce({ clauses: { total: 0, done: 0, percent: null } });

    const result = await availableComplianceTools["get_project_compliance_progress"](
      { project_id: 42 },
      ORG,
    );

    const [sql, options] = query.mock.calls[0];
    expect(sql).toContain("pf.organization_id = :organization_id");
    expect(options.replacements).toEqual({ project_id: 42, organization_id: ORG });
    expect(progress).toHaveBeenNthCalledWith(1, eu, ORG);
    expect(progress).toHaveBeenNthCalledWith(2, iso, ORG);
    expect(result).toEqual({
      project_id: 42,
      framework_count: 2,
      frameworks: [
        { id: 1, name: "EU AI Act", progress: { controls: { total: 30, done: 10, percent: 33 } } },
        { id: 2, name: "ISO 42001", progress: { clauses: { total: 0, done: 0, percent: null } } },
      ],
    });
  });

  it("get_project_compliance_progress reports nothing for a use case without frameworks here", async () => {
    query.mockResolvedValue([]);

    const result = await availableComplianceTools["get_project_compliance_progress"](
      { project_id: 42 },
      ORG,
    );

    expect(result).toEqual({ project_id: 42, frameworks: [], framework_count: 0 });
    expect(progress).not.toHaveBeenCalled();
  });

  it("fetch_roles lists only built-in roles and the caller's own", async () => {
    scopedRoles.mockResolvedValue([]);

    await availableAdminTools["fetch_roles"]({}, ORG);

    expect(scopedRoles).toHaveBeenCalledWith(ORG);
    expect(getAllRolesQuery).not.toHaveBeenCalled();
  });
});
