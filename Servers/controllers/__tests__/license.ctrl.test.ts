import type { Request, Response } from "express";
import { getLicenseStatusHandler } from "../license.ctrl";
import { getLicenseStatus } from "../../services/license/deploymentLicense.service";
import { canManageLicense, getLicenseManager } from "../../services/license/licenseAccess";

jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn() },
  logStructured: jest.fn(),
}));
jest.mock("../../services/license/deploymentLicense.service", () => {
  const actual = jest.requireActual("../../services/license/deploymentLicense.service");
  return { ...actual, getLicenseStatus: jest.fn() };
});
jest.mock("../../services/license/licenseAccess", () => ({
  canManageLicense: jest.fn(),
  getLicenseManager: jest.fn(),
}));
jest.mock("../../database/db", () => ({ sequelize: { query: jest.fn() } }));

const status = getLicenseStatus as jest.Mock;
const canManage = canManageLicense as jest.Mock;
const manager = getLicenseManager as jest.Mock;

const unlicensed = {
  status: "unlicensed",
  licensee: null,
  plan: null,
  seats: null,
  expires_at: null,
  license_id: null,
  uploaded_at: null,
};

const call = async () => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
  await getLicenseStatusHandler({ t: (s: string) => s } as unknown as Request, res);
  return (res.json as jest.Mock).mock.calls[0][0].data;
};

describe("getLicenseStatusHandler", () => {
  afterEach(() => {
    delete process.env.VERIFYWISE_CLOUD;
    jest.clearAllMocks();
  });

  it("returns the real status on a self-hosted deployment", async () => {
    status.mockResolvedValue(unlicensed);
    manager.mockResolvedValue("super_admin");
    canManage.mockResolvedValue(false);
    await expect(call()).resolves.toMatchObject({ status: "unlicensed", cloud: false });
  });

  it("hides the license state from hosted-service customers, whatever it is", async () => {
    process.env.VERIFYWISE_CLOUD = "true";
    status.mockResolvedValue({ ...unlicensed, status: "expired", licensee: "VerifyWise Cloud" });
    manager.mockResolvedValue("super_admin");
    canManage.mockResolvedValue(false);
    const data = await call();
    expect(data).toMatchObject({ status: "cloud", licensee: null, can_manage: false, cloud: true });
    expect(status).not.toHaveBeenCalled();
  });

  it("shows the hosted service's own super admin the real status", async () => {
    process.env.VERIFYWISE_CLOUD = "true";
    status.mockResolvedValue(unlicensed);
    manager.mockResolvedValue("super_admin");
    canManage.mockResolvedValue(true);
    await expect(call()).resolves.toMatchObject({
      status: "unlicensed",
      can_manage: true,
      cloud: true,
    });
  });
});
