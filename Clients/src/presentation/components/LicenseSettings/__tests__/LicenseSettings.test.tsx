import { vi } from "vitest";
import type { LicenseStatus, LicenseStatusName } from "../../../../domain/types/License";

const { showAlert, installLicense, state } = vi.hoisted(() => ({
  showAlert: vi.fn(),
  installLicense: vi.fn(),
  state: { status: undefined as LicenseStatus | undefined },
}));

vi.mock("../../../../infrastructure/api/customAxios", () => ({ showAlert }));
vi.mock("../../../../application/hooks/useLicenseStatus", () => ({
  useLicenseStatus: () => ({ data: state.status, isLoading: false, isError: false }),
  useInstallLicense: () => ({ mutateAsync: installLicense, isPending: false }),
  useRemoveLicense: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import LicenseSettings, { LICENSE_CONTACT_URL } from "../index";

const withStatus = (name: LicenseStatusName, licensee: string | null = null): LicenseStatus => ({
  status: name,
  licensee,
  plan: null,
  seats: null,
  expires_at: null,
  license_id: null,
  uploaded_at: null,
  managed_by: "super_admin",
  can_manage: true,
  cloud: false,
});

describe("LicenseSettings", () => {
  beforeEach(() => {
    showAlert.mockReset();
    installLicense.mockReset();
  });

  it("offers to get a license when there is none", () => {
    state.status = withStatus("unlicensed");
    renderWithProviders(<LicenseSettings />);
    expect(screen.getByTestId("license-contact")).toHaveTextContent(
      "Don't have a license yet? Contact VerifyWise to get one.",
    );
    expect(screen.getByRole("link", { name: "Contact VerifyWise" })).toHaveAttribute(
      "href",
      LICENSE_CONTACT_URL,
    );
  });

  it("offers renewal and more seats when licensed", () => {
    state.status = withStatus("licensed", "Acme Corp");
    renderWithProviders(<LicenseSettings />);
    expect(screen.getByTestId("license-contact")).toHaveTextContent(
      "Need to renew, change plans or add seats? Contact VerifyWise.",
    );
  });

  it("explains the hosted service's license and drops the contact line there", () => {
    state.status = { ...withStatus("licensed", "VerifyWise Cloud"), cloud: true };
    renderWithProviders(<LicenseSettings />);
    expect(screen.getByTestId("license-cloud-note")).toHaveTextContent(
      "Its license covers every organization on it",
    );
    expect(screen.queryByTestId("license-contact")).not.toBeInTheDocument();
  });

  it("opens the contact page in a new tab", () => {
    state.status = withStatus("expired");
    renderWithProviders(<LicenseSettings />);
    const link = screen.getByRole("link", { name: "Contact VerifyWise" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("confirms an added license with a toast, not inline", async () => {
    state.status = withStatus("unlicensed");
    installLicense.mockResolvedValue(withStatus("licensed", "Acme Corp"));
    renderWithProviders(<LicenseSettings />);
    const file = new File(["token.signature"], "acme.vwlicense", { type: "text/plain" });
    fireEvent.change(screen.getByTestId("license-file-input"), { target: { files: [file] } });
    await waitFor(() =>
      expect(showAlert).toHaveBeenCalledWith({
        variant: "success",
        body: "License added for Acme Corp.",
        isToast: true,
      }),
    );
    expect(screen.queryByText("License added for Acme Corp.")).not.toBeInTheDocument();
  });

  it("shows a refused file inline", async () => {
    state.status = withStatus("unlicensed");
    installLicense.mockRejectedValue({
      response: { data: { data: { message: "This license has expired" } } },
    });
    renderWithProviders(<LicenseSettings />);
    const file = new File(["token.signature"], "old.vwlicense", { type: "text/plain" });
    fireEvent.change(screen.getByTestId("license-file-input"), { target: { files: [file] } });
    expect(await screen.findByText("This license has expired")).toBeInTheDocument();
    expect(showAlert).not.toHaveBeenCalled();
  });
});
