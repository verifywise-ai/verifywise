import type { Request } from "express";
import { canManageLicense, getLicenseManager } from "../licenseAccess";
import { countSuperAdmins } from "../../../utils/superAdmin.utils";
import { requestHasPermission } from "../../../utils/rolePermissions.utils";
import { sequelize } from "../../../database/db";

jest.mock("../../../utils/superAdmin.utils", () => ({ countSuperAdmins: jest.fn() }));
jest.mock("../../../utils/rolePermissions.utils", () => ({ requestHasPermission: jest.fn() }));
jest.mock("../../../database/db", () => ({ sequelize: { query: jest.fn() } }));

const superAdmins = countSuperAdmins as jest.MockedFunction<typeof countSuperAdmins>;
const hasPermission = requestHasPermission as jest.MockedFunction<typeof requestHasPermission>;
const query = sequelize.query as unknown as jest.Mock;
/** Sets the deployment's super admin and organization counts. */
const deployment = (superAdminCount: number, organizations: number) => {
  superAdmins.mockResolvedValue(superAdminCount);
  query.mockResolvedValue([{ count: String(organizations) }]);
};

const request = (fields: Partial<Request>) => fields as Request;
const orgAdmin = request({ role: "Admin", organizationId: 1 });

describe("getLicenseManager", () => {
  it("is the super admin when the deployment has one", async () => {
    superAdmins.mockResolvedValue(1);
    await expect(getLicenseManager()).resolves.toBe("super_admin");
  });

  it("falls back to organization admins with no super admin and one organization", async () => {
    deployment(0, 1);
    await expect(getLicenseManager()).resolves.toBe("organization_admin");
  });

  it("never falls back to organization admins on the hosted service", async () => {
    process.env.VERIFYWISE_CLOUD = "true";
    try {
      deployment(0, 1);
      await expect(getLicenseManager()).resolves.toBe("none");
    } finally {
      delete process.env.VERIFYWISE_CLOUD;
    }
  });

  it.each([0, 2, 5])(
    "leaves nobody in charge with no super admin and %i organizations",
    async (organizations) => {
      deployment(0, organizations);
      await expect(getLicenseManager()).resolves.toBe("none");
    },
  );
});

describe("canManageLicense", () => {
  beforeEach(() => {
    superAdmins.mockReset();
    hasPermission.mockReset();
    query.mockReset();
  });

  it("always lets a super admin manage it", async () => {
    superAdmins.mockResolvedValue(1);
    await expect(canManageLicense(request({ isSuperAdmin: true }))).resolves.toBe(true);
  });

  it("refuses an organization admin when a super admin exists", async () => {
    superAdmins.mockResolvedValue(1);
    hasPermission.mockResolvedValue(true);
    await expect(canManageLicense(orgAdmin)).resolves.toBe(false);
  });

  it("lets an organization admin manage it with no super admin and one organization", async () => {
    deployment(0, 1);
    hasPermission.mockResolvedValue(true);
    await expect(canManageLicense(orgAdmin)).resolves.toBe(true);
    expect(hasPermission).toHaveBeenCalledWith(orgAdmin, "organization.admin");
  });

  it("refuses an organization admin when several organizations share the deployment", async () => {
    deployment(0, 3);
    hasPermission.mockResolvedValue(true);
    await expect(canManageLicense(orgAdmin)).resolves.toBe(false);
  });

  it("refuses a user without organization.admin even with no super admin", async () => {
    deployment(0, 1);
    hasPermission.mockResolvedValue(false);
    await expect(canManageLicense(request({ role: "Editor", organizationId: 1 }))).resolves.toBe(
      false,
    );
  });

  it("refuses a request with no role or organization", async () => {
    deployment(0, 1);
    hasPermission.mockResolvedValue(true);
    await expect(canManageLicense(request({}))).resolves.toBe(false);
    await expect(canManageLicense(request({ role: "Admin" }))).resolves.toBe(false);
  });

  it("uses the manager it is given instead of counting again", async () => {
    hasPermission.mockResolvedValue(true);
    await expect(canManageLicense(orgAdmin, "organization_admin")).resolves.toBe(true);
    expect(superAdmins).not.toHaveBeenCalled();
  });
});
