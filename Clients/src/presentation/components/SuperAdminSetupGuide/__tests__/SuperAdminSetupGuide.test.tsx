import { vi } from "vitest";
import type { LicenseStatus, LicenseStatusName } from "../../../../domain/types/License";
import type { Organization } from "../../../../application/repository/superAdmin.repository";

const { navigate, state } = vi.hoisted(() => ({
  navigate: vi.fn(),
  state: {
    license: undefined as LicenseStatus | undefined,
    monitoringEnabled: false,
  },
}));

vi.mock("react-router", () => ({
  MemoryRouter: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useNavigate: () => navigate,
}));
vi.mock("../../../../application/hooks/useAuth", () => ({ useAuth: () => ({ userId: 7 }) }));
vi.mock("../../../../application/hooks/useLicenseStatus", () => ({
  useLicenseStatus: () => ({ data: state.license, isSuccess: true }),
}));
vi.mock("../../../../application/repository/superAdmin.repository", () => ({
  getMonitoringConfig: () =>
    Promise.resolve({ data: { data: { enabled: state.monitoringEnabled } } }),
}));

import { fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import SuperAdminSetupGuide from "../index";

const license = (status: LicenseStatusName, cloud = false): LicenseStatus => ({
  status,
  licensee: null,
  plan: null,
  seats: null,
  expires_at: null,
  license_id: null,
  uploaded_at: null,
  managed_by: "super_admin",
  can_manage: true,
  cloud,
});

const org = (id: number, user_count: number): Organization => ({
  id,
  name: `Org ${id}`,
  logo: "",
  created_at: "2026-11-01T00:00:00Z",
  onboarding_status: "completed",
  user_count,
});

const renderGuide = (organizations: Organization[], onCreateOrganization = vi.fn()) =>
  renderWithProviders(
    <SuperAdminSetupGuide
      organizations={organizations}
      organizationsLoaded
      onCreateOrganization={onCreateOrganization}
    />,
  );

const stepDone = (id: string) => screen.getByTestId(`setup-step-${id}`).getAttribute("data-done");

describe("SuperAdminSetupGuide", () => {
  beforeEach(() => {
    navigate.mockReset();
    localStorage.clear();
    state.license = license("unlicensed");
    state.monitoringEnabled = false;
  });

  it("starts with nothing done on a fresh deployment and opens the explainer", async () => {
    const onCreate = vi.fn();
    renderGuide([], onCreate);
    expect(await screen.findByText("Set up this deployment")).toBeInTheDocument();
    expect(screen.getByText(/0 of 3 steps done/)).toBeInTheDocument();
    expect(stepDone("organization")).toBe("false");
    expect(screen.getByText(/You manage the deployment itself/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Create organization" }));
    expect(onCreate).toHaveBeenCalled();
  });

  it("ticks steps off from real data", async () => {
    renderGuide([org(1, 2)]);
    await screen.findByText("Set up this deployment");
    expect(stepDone("organization")).toBe("true");
    expect(stepDone("admin")).toBe("true");
    expect(stepDone("license")).toBe("false");
    expect(screen.getByText(/2 of 3 steps done/)).toBeInTheDocument();
  });

  it("links 'Add an admin' to the first empty organization while none has users", async () => {
    renderGuide([org(4, 0), org(5, 0)]);
    fireEvent.click(await screen.findByRole("button", { name: "Add an admin" }));
    expect(navigate).toHaveBeenCalledWith("/super-admin/organizations/4/users");
  });

  it("links 'Add license' to the License tab", async () => {
    renderGuide([org(1, 1)]);
    fireEvent.click(await screen.findByRole("button", { name: "Add license" }));
    expect(navigate).toHaveBeenCalledWith("/super-admin/settings/license");
  });

  it("hides itself once the required steps are done, even without monitoring", async () => {
    state.license = license("licensed");
    renderGuide([org(1, 1)]);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId("setup-guide")).not.toBeInTheDocument();
    expect(screen.queryByTestId("setup-guide-show")).not.toBeInTheDocument();
  });

  it("remembers a dismissal per user and can be brought back", async () => {
    renderGuide([org(1, 1)]);
    fireEvent.click(await screen.findByRole("button", { name: "Hide setup guide" }));
    expect(screen.queryByTestId("setup-guide")).not.toBeInTheDocument();
    expect(localStorage.getItem("vw:super-admin-setup-guide-hidden:7")).toBe("true");
    fireEvent.click(screen.getByTestId("setup-guide-show"));
    expect(screen.getByTestId("setup-guide")).toBeInTheDocument();
    expect(localStorage.getItem("vw:super-admin-setup-guide-hidden:7")).toBeNull();
  });

  it("explains the hosted service's license on the cloud", async () => {
    state.license = license("unlicensed", true);
    renderGuide([org(1, 1)]);
    expect(
      await screen.findByText(/The hosted service's license covers every organization/),
    ).toBeInTheDocument();
  });
});
