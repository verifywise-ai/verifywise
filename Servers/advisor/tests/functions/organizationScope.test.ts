import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../database/db", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../../../utils/role.utils", () => ({
  getAllRolesQuery: jest.fn(),
  getAllRolesForOrganizationQuery: jest.fn(),
}));

import { sequelize } from "../../../database/db";
import { getAllRolesForOrganizationQuery, getAllRolesQuery } from "../../../utils/role.utils";
import { availableComplianceTools } from "../../functions/complianceFunctions";
import { availableAdminTools } from "../../functions/adminFunctions";

const query = sequelize.query as unknown as jest.Mock<(...args: any[]) => Promise<any>>;
const scopedRoles = getAllRolesForOrganizationQuery as unknown as jest.Mock<
  (organizationId: number | null) => Promise<any[]>
>;

const ORG = 7;

describe("Advisor tools stay inside the caller's organization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("get_project_compliance_progress filters every query by the caller's organization", async () => {
    query.mockResolvedValue([{}]);

    await availableComplianceTools["get_project_compliance_progress"]({ project_id: 42 }, ORG);

    expect(query).toHaveBeenCalled();
    for (const [sql, options] of query.mock.calls) {
      expect(sql).toContain("organization_id = :organization_id");
      expect(options.replacements).toMatchObject({ project_id: 42, organization_id: ORG });
    }
  });

  it("fetch_roles lists only built-in roles and the caller's own", async () => {
    scopedRoles.mockResolvedValue([]);

    await availableAdminTools["fetch_roles"]({}, ORG);

    expect(scopedRoles).toHaveBeenCalledWith(ORG);
    expect(getAllRolesQuery).not.toHaveBeenCalled();
  });
});
