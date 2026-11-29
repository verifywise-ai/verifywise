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
import LicenseBadge, { LICENSE_SETTINGS_PATH } from "../index";

const withStatus = (name: LicenseStatusName): LicenseStatus => ({
  status: name,
  licensee: null,
  plan: null,
  seats: null,
  expires_at: null,
  license_id: null,
  uploaded_at: null,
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

  it("takes a super admin to the License tab", () => {
    isSuperAdmin = true;
    status = withStatus("unlicensed");
    renderWithProviders(<LicenseBadge collapsed={false} />);
    fireEvent.click(screen.getByTestId("license-badge"));
    expect(navigate).toHaveBeenCalledWith(LICENSE_SETTINGS_PATH);
  });

  it("does not navigate for other users", () => {
    status = withStatus("unlicensed");
    renderWithProviders(<LicenseBadge collapsed={false} />);
    fireEvent.click(screen.getByTestId("license-badge"));
    expect(navigate).not.toHaveBeenCalled();
  });
});
