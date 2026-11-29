import { vi } from "vitest";
import type { LicenseStatus, LicenseStatusName } from "../../../../domain/types/License";

const navigate = vi.fn();
let isSuperAdmin = false;
let status: LicenseStatus | undefined;

vi.mock("react-router", () => ({
  MemoryRouter: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useNavigate: () => navigate,
}));
vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ isSuperAdmin }),
}));
vi.mock("../../../../application/hooks/useLicenseStatus", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../../application/hooks/useLicenseStatus")>();
  return { ...actual, useLicenseStatus: () => ({ data: status }) };
});

import { fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import LicenseBadge, { ORGANIZATION_LICENSE_PATH, SUPER_ADMIN_LICENSE_PATH } from "../index";

const withStatus = (
  name: LicenseStatusName,
  access: Pick<LicenseStatus, "managed_by" | "can_manage"> = {
    managed_by: "super_admin",
    can_manage: false,
  },
): LicenseStatus => ({
  status: name,
  licensee: null,
  plan: null,
  seats: null,
  expires_at: null,
  license_id: null,
  uploaded_at: null,
  cloud: false,
  ...access,
});

describe("LicenseBadge", () => {
  beforeEach(() => {
    navigate.mockReset();
    isSuperAdmin = false;
    status = undefined;
  });

  it("shows the evaluation badge on an unlicensed deployment", () => {
    status = withStatus("unlicensed");
    renderWithProviders(<LicenseBadge collapsed={false} />);
    expect(screen.getByText("Evaluation use only")).toBeInTheDocument();
  });

  it.each([
    ["expired", "License expired"],
    ["invalid", "License not valid"],
  ] as const)("names the problem when the license is %s", (name, label) => {
    status = withStatus(name);
    renderWithProviders(<LicenseBadge collapsed={false} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it.each(["licensed", "cloud"] as const)("renders nothing when the status is %s", (name) => {
    status = withStatus(name);
    renderWithProviders(<LicenseBadge collapsed={false} />);
    expect(screen.queryByTestId("license-badge")).not.toBeInTheDocument();
  });

  it("renders nothing while the status is loading", () => {
    renderWithProviders(<LicenseBadge collapsed={false} />);
    expect(screen.queryByTestId("license-badge")).not.toBeInTheDocument();
  });

  it("hides the label when the sidebar is collapsed", () => {
    status = withStatus("unlicensed");
    renderWithProviders(<LicenseBadge collapsed />);
    expect(screen.getByTestId("license-badge")).toBeInTheDocument();
    expect(screen.queryByText("Evaluation use only")).not.toBeInTheDocument();
  });

  it("takes a super admin to Super Admin settings", () => {
    isSuperAdmin = true;
    status = withStatus("unlicensed", { managed_by: "super_admin", can_manage: true });
    renderWithProviders(<LicenseBadge collapsed={false} />);
    fireEvent.click(screen.getByTestId("license-badge"));
    expect(navigate).toHaveBeenCalledWith(SUPER_ADMIN_LICENSE_PATH);
  });

  it("takes an organization admin to organization Settings when there is no super admin", () => {
    status = withStatus("unlicensed", { managed_by: "organization_admin", can_manage: true });
    renderWithProviders(<LicenseBadge collapsed={false} />);
    fireEvent.click(screen.getByTestId("license-badge"));
    expect(navigate).toHaveBeenCalledWith(ORGANIZATION_LICENSE_PATH);
  });

  it("does not navigate for users who cannot manage the license", () => {
    status = withStatus("unlicensed");
    renderWithProviders(<LicenseBadge collapsed={false} />);
    fireEvent.click(screen.getByTestId("license-badge"));
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each([
    ["super_admin", "A super admin can add a license."],
    ["organization_admin", "An organization admin can add a license."],
    ["none", "A super admin has to be set up before a license can be added."],
  ] as const)("tells other users who to ask when managed by %s", (managedBy, hint) => {
    status = withStatus("unlicensed", { managed_by: managedBy, can_manage: false });
    renderWithProviders(<LicenseBadge collapsed={false} />);
    expect(screen.getByTestId("license-badge").getAttribute("aria-label")).toContain(hint);
  });
});
