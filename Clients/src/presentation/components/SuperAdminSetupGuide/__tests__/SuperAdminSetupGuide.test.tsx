import { vi } from "vitest";
import type { Organization } from "../../../../application/repository/superAdmin.repository";

const { navigate, state } = vi.hoisted(() => ({
  navigate: vi.fn(),
  state: { monitoringEnabled: false },
}));

vi.mock("react-router", () => ({
  MemoryRouter: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useNavigate: () => navigate,
}));
vi.mock("../../../../application/hooks/useAuth", () => ({ useAuth: () => ({ userId: 7 }) }));
vi.mock("../../../../application/repository/superAdmin.repository", () => ({
  getMonitoringConfig: () =>
    Promise.resolve({ data: { data: { enabled: state.monitoringEnabled } } }),
}));

import { fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import SuperAdminSetupGuide from "../index";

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
    state.monitoringEnabled = false;
  });

  it("starts with nothing done on a fresh deployment and opens the explainer", async () => {
    const onCreate = vi.fn();
    renderGuide([], onCreate);
    expect(await screen.findByText("Set up this deployment")).toBeInTheDocument();
    expect(screen.getByText(/0 of 2 steps done/)).toBeInTheDocument();
    expect(stepDone("organization")).toBe("false");
    expect(screen.getByText(/You manage the deployment itself/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Create organization" }));
    expect(onCreate).toHaveBeenCalled();
  });

  it("ticks steps off from real data", async () => {
    renderGuide([org(1, 0)]);
    await screen.findByText("Set up this deployment");
    expect(stepDone("organization")).toBe("true");
    expect(stepDone("admin")).toBe("false");
    expect(screen.getByText(/1 of 2 steps done/)).toBeInTheDocument();
  });

  it("links 'Add an admin' to the first empty organization while none has users", async () => {
    renderGuide([org(4, 0), org(5, 0)]);
    fireEvent.click(await screen.findByRole("button", { name: "Add an admin" }));
    expect(navigate).toHaveBeenCalledWith("/super-admin/organizations/4/users");
  });

  it("links 'Set up monitoring' to the Monitoring tab", async () => {
    renderGuide([org(1, 0)]);
    fireEvent.click(await screen.findByRole("button", { name: "Set up monitoring" }));
    expect(navigate).toHaveBeenCalledWith("/super-admin/settings/monitoring");
  });

  it("hides itself once the required steps are done, even without monitoring", async () => {
    renderGuide([org(1, 1)]);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId("setup-guide")).not.toBeInTheDocument();
    expect(screen.queryByTestId("setup-guide-show")).not.toBeInTheDocument();
  });

  it("remembers a dismissal per user and can be brought back", async () => {
    renderGuide([org(1, 0)]);
    fireEvent.click(await screen.findByRole("button", { name: "Hide setup guide" }));
    expect(screen.queryByTestId("setup-guide")).not.toBeInTheDocument();
    expect(localStorage.getItem("vw:super-admin-setup-guide-hidden:7")).toBe("true");
    fireEvent.click(screen.getByTestId("setup-guide-show"));
    expect(screen.getByTestId("setup-guide")).toBeInTheDocument();
    expect(localStorage.getItem("vw:super-admin-setup-guide-hidden:7")).toBeNull();
  });
});
