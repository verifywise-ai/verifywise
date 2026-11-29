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

jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
  logStructured: jest.fn(),
  logStructuredError: jest.fn(),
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
import { logStructured, logStructuredError } from "../../../utils/logger/fileLogger";
import { MAX_LOGO_BYTES } from "../../../utils/pdf/logoDataUri";

const mockOrganization = getOrganizationByIdQuery as jest.Mock;
const mockUploadedLogo = getCompanyLogoQuery as jest.Mock;
const mockLog = logStructured as jest.Mock;
const mockLogError = logStructuredError as jest.Mock;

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
    mockLog.mockClear();
    mockLogError.mockClear();
  });

  it("keeps organizations.logo when it is an inline svg data URI", async () => {
    const svg = `data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}`;
    mockOrganization.mockResolvedValue({ name: "Acme", logo: svg });
    expect((await branding()).organizationLogo).toBe(svg);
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
    "data:image/svg+xml,<svg/>",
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

  it("inlines an uploaded svg logo", async () => {
    mockOrganization.mockResolvedValue({ name: "Acme" });
    const svg = Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>');
    mockUploadedLogo.mockResolvedValue({ content: svg, type: "image/svg+xml" });
    expect((await branding()).organizationLogo).toBe(
      `data:image/svg+xml;base64,${svg.toString("base64")}`,
    );
  });

  it("uses the bytes, not the stored type, and logs an upload that is not an allowed image", async () => {
    mockOrganization.mockResolvedValue({ name: "Acme" });
    mockUploadedLogo.mockResolvedValue({ content: Buffer.from("%PDF-1.7"), type: "image/png" });
    expect((await branding()).organizationLogo).toBeUndefined();
    expect(mockLog).toHaveBeenCalledWith(
      "processing",
      expect.stringContaining("not a png, jpeg, gif, webp or svg image"),
      "collectBranding",
      "dataCollector.ts",
    );
  });

  it("logs an uploaded logo over 5 MB and leaves it off", async () => {
    mockOrganization.mockResolvedValue({ name: "Acme" });
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_LOGO_BYTES)]);
    mockUploadedLogo.mockResolvedValue({ content: big, type: "image/png" });
    expect((await branding()).organizationLogo).toBeUndefined();
    expect(mockLog).toHaveBeenCalledWith(
      "processing",
      expect.stringContaining("larger than 5 MB"),
      "collectBranding",
      "dataCollector.ts",
    );
  });

  it("logs nothing when no logo was uploaded", async () => {
    mockOrganization.mockResolvedValue({ name: "Acme" });
    expect((await branding()).organizationLogo).toBeUndefined();
    expect(mockLog).not.toHaveBeenCalledWith(
      "processing",
      expect.stringContaining("uploaded logo"),
      expect.anything(),
      expect.anything(),
    );
  });

  it("still produces the report when the uploaded logo cannot be read", async () => {
    mockOrganization.mockResolvedValue({ name: "Acme" });
    mockUploadedLogo.mockRejectedValue(new Error("storage unavailable"));
    const result = await branding();
    expect(result.organizationLogo).toBeUndefined();
    expect(result.organizationName).toBe("Acme");
    expect(mockLogError).toHaveBeenCalledWith(
      "report branding: uploaded logo not read",
      expect.any(Error),
      "collectBranding",
      "dataCollector.ts",
    );
  });
});
