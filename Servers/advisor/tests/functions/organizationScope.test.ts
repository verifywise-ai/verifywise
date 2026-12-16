import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../../database/db", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../../../utils/eu.utils", () => ({
  countSubControlsEUByProjectId: jest.fn(),
  countAnswersEUByProjectId: jest.fn(),
}));
jest.mock("../../../utils/frameworkImpl.utils", () => ({ getFrameworkDashboardQuery: jest.fn() }));
jest.mock("../../../utils/role.utils", () => ({
  getAllRolesQuery: jest.fn(),
  getAllRolesForOrganizationQuery: jest.fn(),
}));

import { sequelize } from "../../../database/db";
import { getAllRolesForOrganizationQuery, getAllRolesQuery } from "../../../utils/role.utils";
import { countAnswersEUByProjectId, countSubControlsEUByProjectId } from "../../../utils/eu.utils";
import { getFrameworkDashboardQuery } from "../../../utils/frameworkImpl.utils";
import { availableComplianceTools } from "../../functions/complianceFunctions";
import { availableAdminTools } from "../../functions/adminFunctions";

const query = sequelize.query as unknown as jest.Mock<(...args: any[]) => Promise<any>>;
const scopedRoles = getAllRolesForOrganizationQuery as unknown as jest.Mock<
  (organizationId: number | null) => Promise<any[]>
>;

const euControls = countSubControlsEUByProjectId as unknown as jest.Mock<(...args: any[]) => any>;
const euAnswers = countAnswersEUByProjectId as unknown as jest.Mock<(...args: any[]) => any>;
const dashboard = getFrameworkDashboardQuery as unknown as jest.Mock<(...args: any[]) => any>;

const ORG = 7;

describe("Advisor tools stay inside the caller's organization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("get_project_compliance_progress counts each framework of the use case in the caller's organization", async () => {
    query.mockResolvedValue([
      { project_framework_id: 100, framework_id: 1, framework_name: "EU AI Act" },
      { project_framework_id: 101, framework_id: 12, framework_name: "NYC Local Law 144" },
    ]);
    euControls.mockResolvedValue({ totalSubcontrols: "30", doneSubcontrols: "10" });
    euAnswers.mockResolvedValue({ totalAssessments: "65", answeredAssessments: "22" });
    dashboard.mockResolvedValue({ progress: { total: 10, done: 5 } });

    const result = await availableComplianceTools["get_project_compliance_progress"](
      { project_id: 42 },
      ORG,
    );

    const [sql, options] = query.mock.calls[0];
    expect(sql).toContain("pf.organization_id = :organization_id");
    expect(options.replacements).toEqual({ project_id: 42, organization_id: ORG });
    expect(euControls).toHaveBeenCalledWith(100, ORG);
    expect(euAnswers).toHaveBeenCalledWith(100, ORG);
    expect(dashboard).toHaveBeenCalledWith(12, 101, ORG);
    expect(result.frameworks).toEqual([
      { id: 1, name: "EU AI Act", control_progress: { total: 30, completed: 10, percentage: 33 } },
      {
        id: 12,
        name: "NYC Local Law 144",
        control_progress: { total: 10, completed: 5, percentage: 50 },
      },
    ]);
    expect(result.control_progress).toEqual({ total: 40, completed: 15, percentage: 38 });
    expect(result.assessment_progress).toEqual({
      total_questions: 65,
      answered_questions: 22,
      percentage: 34,
    });
  });

  it("get_project_compliance_progress reports nothing for a use case without frameworks here", async () => {
    query.mockResolvedValue([]);

    const result = await availableComplianceTools["get_project_compliance_progress"](
      { project_id: 42 },
      ORG,
    );

    expect(result.framework_count).toBe(0);
    expect(result.control_progress).toEqual({ total: 0, completed: 0, percentage: 0 });
    expect(euControls).not.toHaveBeenCalled();
    expect(dashboard).not.toHaveBeenCalled();
  });

  it("fetch_roles lists only built-in roles and the caller's own", async () => {
    scopedRoles.mockResolvedValue([]);

    await availableAdminTools["fetch_roles"]({}, ORG);

    expect(scopedRoles).toHaveBeenCalledWith(ORG);
    expect(getAllRolesQuery).not.toHaveBeenCalled();
  });
});
