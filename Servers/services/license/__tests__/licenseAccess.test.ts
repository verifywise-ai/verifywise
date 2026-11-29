import type { Request } from "express";
import { canManageLicense, getLicenseManager } from "../licenseAccess";
import { countSuperAdmins } from "../../../utils/superAdmin.utils";
import { requestHasPermission } from "../../../utils/rolePermissions.utils";

jest.mock("../../../utils/superAdmin.utils", () => ({ countSuperAdmins: jest.fn() }));
jest.mock("../../../utils/rolePermissions.utils", () => ({ requestHasPermission: jest.fn() }));

const superAdmins = countSuperAdmins as jest.MockedFunction<typeof countSuperAdmins>;
const hasPermission = requestHasPermission as jest.MockedFunction<typeof requestHasPermission>;

const request = (fields: Partial<Request>) => fields as Request;
const orgAdmin = request({ role: "Admin", organizationId: 1 });

describe("getLicenseManager", () => {
  it("is the super admin when the deployment has one", async () => {
    superAdmins.mockResolvedValue(1);
    await expect(getLicenseManager()).resolves.toBe("super_admin");
  });

  it("falls back to organization admins when there is no super admin", async () => {
    superAdmins.mockResolvedValue(0);
    await expect(getLicenseManager()).resolves.toBe("organization_admin");
  });
});

describe("canManageLicense", () => {
  beforeEach(() => {
    superAdmins.mockReset();
    hasPermission.mockReset();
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

  it("lets an organization admin manage it when there is no super admin", async () => {
    superAdmins.mockResolvedValue(0);
    hasPermission.mockResolvedValue(true);
    await expect(canManageLicense(orgAdmin)).resolves.toBe(true);
    expect(hasPermission).toHaveBeenCalledWith(orgAdmin, "organization.admin");
  });

  it("refuses a user without organization.admin even with no super admin", async () => {
    superAdmins.mockResolvedValue(0);
    hasPermission.mockResolvedValue(false);
    await expect(canManageLicense(request({ role: "Editor", organizationId: 1 }))).resolves.toBe(
      false,
    );
  });

  it("refuses a request with no role or organization", async () => {
    superAdmins.mockResolvedValue(0);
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
