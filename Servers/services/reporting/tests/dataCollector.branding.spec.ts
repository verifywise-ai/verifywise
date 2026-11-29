/**
 * @fileoverview Report branding: the logo placed on the cover is always an
 * inline image data URI. organizations.logo is kept only when it is one;
 * otherwise the logo uploaded in Settings is read and inlined.
 */

jest.mock("../../../database/db", () => ({
  sequelize: { query: jest.fn().mockResolvedValue([]) },
}));

jest.mock("../../../utils/reporting.utils", () => ({
  getProjectRisksReportQuery: jest.fn().mockResolvedValue([]),
  getAssessmentReportQuery: jest.fn().mockResolvedValue([]),
  getComplianceReportQuery: jest.fn().mockResolvedValue([]),
  getClausesReportQuery: jest.fn().mockResolvedValue([]),
  getAnnexesReportQuery: jest.fn().mockResolvedValue([]),
}));

jest.mock("../../../utils/organization.utils", () => ({
  getOrganizationByIdQuery: jest.fn(),
}));

jest.mock("../../../utils/aiTrustCentre.utils", () => ({
  getCompanyLogoQuery: jest.fn(),
}));

jest.mock("../../../utils/user.utils", () => ({
  getUserByIdQuery: jest.fn().mockResolvedValue({ name: "A", surname: "B", organization_id: 10 }),
}));

jest.mock("../../../utils/project.utils", () => ({
  getProjectByIdQuery: jest.fn().mockResolvedValue(null),
}));

jest.mock("../../../utils/framework.utils", () => ({
  getAllFrameworkByIdQuery: jest.fn().mockResolvedValue(null),
}));

import { createScopedDataCollector } from "../dataCollector";
import { getOrganizationByIdQuery } from "../../../utils/organization.utils";
import { getCompanyLogoQuery } from "../../../utils/aiTrustCentre.utils";

const mockOrganization = getOrganizationByIdQuery as jest.Mock;
const mockUploadedLogo = getCompanyLogoQuery as jest.Mock;

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const PNG_DATA_URI = `data:image/png;base64,${PNG.toString("base64")}`;

async function branding() {
  const data = await createScopedDataCollector(10, 5, "organization", []).collectAllData([]);
  return data.branding;
}

describe("report branding logo", () => {
  beforeEach(() => {
    mockOrganization.mockReset();
    mockUploadedLogo.mockReset().mockResolvedValue(null);
  });

  it("keeps organizations.logo when it is an inline image data URI", async () => {
    mockOrganization.mockResolvedValue({ name: "Acme", logo: "data:image/gif;base64,R0lGODlh" });
    const result = await branding();
    expect(result.organizationLogo).toBe("data:image/gif;base64,R0lGODlh");
    expect(result.organizationName).toBe("Acme");
    expect(mockUploadedLogo).not.toHaveBeenCalled();
  });

  it.each([
    "https://example.com/logo.png",
    "http://127.0.0.1:3000/health/live",
    "file:///etc/hosts",
    "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
  ])("drops organizations.logo %s and shows the name when nothing is uploaded", async (logo) => {
    mockOrganization.mockResolvedValue({ name: "Acme", logo });
    const result = await branding();
    expect(result.organizationLogo).toBeUndefined();
    expect(result.organizationName).toBe("Acme");
  });

  it("inlines the logo uploaded in Settings when organizations.logo is a URL", async () => {
    mockOrganization.mockResolvedValue({ name: "Acme", logo: "https://example.com/logo.png" });
    mockUploadedLogo.mockResolvedValue({ content: PNG, type: "image/png" });
    const result = await branding();
    expect(mockUploadedLogo).toHaveBeenCalledWith(10);
    expect(result.organizationLogo).toBe(PNG_DATA_URI);
  });

  it("inlines the uploaded logo when organizations.logo is empty", async () => {
    mockOrganization.mockResolvedValue({ name: "Acme", logo: null });
    mockUploadedLogo.mockResolvedValue({ content: PNG, type: "image/png" });
    expect((await branding()).organizationLogo).toBe(PNG_DATA_URI);
  });

  it("uses the bytes, not the stored type, and drops an upload that is not an allowed image", async () => {
    mockOrganization.mockResolvedValue({ name: "Acme" });
    mockUploadedLogo.mockResolvedValue({ content: Buffer.from("<svg/>"), type: "image/png" });
    expect((await branding()).organizationLogo).toBeUndefined();
  });

  it("still produces the report when the uploaded logo cannot be read", async () => {
    mockOrganization.mockResolvedValue({ name: "Acme" });
    mockUploadedLogo.mockRejectedValue(new Error("storage unavailable"));
    const result = await branding();
    expect(result.organizationLogo).toBeUndefined();
    expect(result.organizationName).toBe("Acme");
  });
});
