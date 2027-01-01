import { fireEvent, screen } from "@testing-library/react";
import { Route, Routes, useLocation } from "react-router";
import { renderWithProviders } from "../../../../test/renderWithProviders";

let mockRole = "Admin";
let mockHasOrganizationAdmin = true;
let mockPermissionsLoading = false;
let mockIsSuperAdmin = false;

// Mock hooks
vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({
    userRoleName: mockRole,
    isSuperAdmin: mockIsSuperAdmin,
  }),
}));
let mockHasRolesManage = false;
let mockHasWebhooksAdmin = false;
vi.mock("../../../../application/hooks/useMyPermissions", () => ({
  // While loading (or disabled, before a user is known) React Query has no
  // data; v5 reports a disabled query as not loading.
  useMyPermissions: () => ({
    permissions: mockPermissionsLoading
      ? undefined
      : [
          ...(mockHasOrganizationAdmin ? ["organization.admin"] : []),
          ...(mockHasRolesManage ? ["roles.manage"] : []),
          ...(mockHasWebhooksAdmin ? ["webhooks.admin"] : []),
        ],
    isLoading: false,
    error: null,
  }),
}));
vi.mock("../../../../application/hooks/useCan", () => {
  const useCan = (key: string) =>
    !mockPermissionsLoading &&
    ((key === "organization.admin" && mockHasOrganizationAdmin) ||
      (key === "roles.manage" && mockHasRolesManage) ||
      (key === "webhooks.admin" && mockHasWebhooksAdmin));
  return {
    useCan,
    useCanCheck: () => useCan,
    usePermissionsSettled: () => !mockPermissionsLoading,
  };
});

// RolesTab mounts (hidden) whenever the tab is permitted — its hooks must not
// throw or the whole settings page falls into the error boundary (#5253).
vi.mock("../../../../application/hooks/useRoles", () => ({
  useRoles: () => ({ roles: [], loading: false, error: null, refreshRoles: vi.fn() }),
}));
vi.mock("../../../../application/hooks/useRolePermissions", () => ({
  usePermissionCatalog: () => ({ data: [], isLoading: false }),
  useRolePermissions: () => ({ data: [], isLoading: false }),
  useReplaceRolePermissions: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

// Mock child tab components
vi.mock("../Profile/index", () => ({
  default: () => <div data-testid="profile-tab" />,
}));

vi.mock("../Password/index", () => ({
  default: () => <div data-testid="password-tab" />,
}));

vi.mock("../Team/index", () => ({
  default: () => <div data-testid="team-tab" />,
}));

vi.mock("../Organization", () => ({
  default: () => <div data-testid="organization-tab" />,
}));

vi.mock("../Preferences/index", () => ({
  default: () => <div data-testid="preferences-tab" />,
}));

vi.mock("../Features/index", () => ({
  default: () => <div data-testid="features-tab" />,
}));

vi.mock("../ApiKeys", () => ({
  default: () => <div data-testid="apikeys-tab" />,
}));

vi.mock("../Webhooks", () => ({
  default: () => <div data-testid="webhooks-tab" />,
}));

vi.mock("../McpConnect", () => ({
  default: ({ disabledReason }: { disabledReason?: string }) => (
    <div data-testid="mcp-tab">
      {disabledReason && <p data-testid="mcp-disabled">{disabledReason}</p>}
    </div>
  ),
}));

vi.mock("../AuditLedger", () => ({
  default: () => <div data-testid="audit-ledger-tab" />,
}));

vi.mock("../DataRetention", () => ({
  default: () => <div data-testid="data-retention-tab" />,
}));

vi.mock("../UseCaseTemplates", () => ({
  default: () => <div data-testid="use-case-templates-tab" />,
}));

vi.mock("../Groups", () => ({
  default: () => <div data-testid="groups-tab" />,
}));

vi.mock("../../../components/HelperIcon", () => ({
  default: () => null,
  HelperIcon: () => null,
}));

import ProfilePage from "../index";

function PathProbe() {
  const { pathname, search } = useLocation();
  return (
    <div data-testid="path" data-search={search}>
      {pathname}
    </div>
  );
}

/** Render the page under the real /settings/:tab route, as the app does. */
function renderAt(route: string) {
  return renderWithProviders(
    <Routes>
      <Route
        path="/settings/:tab?"
        element={
          <>
            <ProfilePage />
            <PathProbe />
          </>
        }
      />
    </Routes>,
    { route },
  );
}

describe("SettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRole = "Admin";
    mockHasOrganizationAdmin = true;
    mockPermissionsLoading = false;
    mockIsSuperAdmin = false;
    mockHasRolesManage = false;
    mockHasWebhooksAdmin = false;
  });

  it("opens the Data retention tab from a direct link when permitted", () => {
    renderAt("/settings/data-retention");
    expect(screen.getByTestId("data-retention-tab")).toBeInTheDocument();
    expect(screen.getByTestId("path")).toHaveTextContent("/settings/data-retention");
  });

  it("falls back to the default tab on a direct link without organization.admin", () => {
    mockRole = "Editor";
    mockHasOrganizationAdmin = false;
    renderAt("/settings/data-retention");
    expect(screen.getByTestId("path")).toHaveTextContent(/^\/settings$/);
    expect(screen.getByTestId("profile-tab")).toBeInTheDocument();
    expect(screen.queryByTestId("data-retention-tab")).not.toBeInTheDocument();
  });

  it("stays on the tab when permissions are loaded and include organization.admin", () => {
    mockRole = "Compliance lead";
    renderAt("/settings/data-retention");
    expect(screen.getByTestId("path")).toHaveTextContent("/settings/data-retention");
    expect(screen.getByTestId("data-retention-tab")).toBeInTheDocument();
  });

  it("does not redirect while the permissions query is disabled or pending", () => {
    mockPermissionsLoading = true;
    renderAt("/settings/data-retention");
    expect(screen.getByTestId("path")).toHaveTextContent("/settings/data-retention");
  });

  it("shows the Data retention tab to a custom role granted organization.admin", () => {
    mockRole = "Compliance lead";
    renderWithProviders(<ProfilePage />, { route: "/settings" });
    expect(screen.getByText("Data retention")).toBeInTheDocument();
    // The audit ledger tab still follows the Admin role.
    expect(screen.queryByText("Audit ledger")).not.toBeInTheDocument();
  });

  it("hides the Data retention tab without organization.admin", () => {
    mockRole = "Editor";
    mockHasOrganizationAdmin = false;
    renderWithProviders(<ProfilePage />, { route: "/settings" });
    expect(screen.queryByText("Data retention")).not.toBeInTheDocument();
  });

  it("opens the Use case templates tab from a direct link with organization.admin", () => {
    mockRole = "Compliance lead";
    renderAt("/settings/use-case-templates");
    expect(screen.getByRole("button", { name: "Use case templates" })).toBeInTheDocument();
    expect(screen.getByTestId("path")).toHaveTextContent("/settings/use-case-templates");
    expect(screen.getByTestId("use-case-templates-tab")).toBeInTheDocument();
  });

  it("the tab is hidden without organization.admin", () => {
    mockRole = "Editor";
    mockHasOrganizationAdmin = false;
    renderWithProviders(<ProfilePage />, { route: "/settings" });
    expect(screen.queryByText("Use case templates")).not.toBeInTheDocument();
  });

  it("falls back to the default tab on a direct Use case templates link without organization.admin", () => {
    mockRole = "Editor";
    mockHasOrganizationAdmin = false;
    renderAt("/settings/use-case-templates");
    expect(screen.getByTestId("path")).toHaveTextContent(/^\/settings$/);
    expect(screen.queryByTestId("use-case-templates-tab")).not.toBeInTheDocument();
  });

  it("switches section from the sidebar and updates the URL", () => {
    renderAt("/settings");
    fireEvent.click(screen.getByRole("button", { name: "Groups" }));
    expect(screen.getByTestId("path")).toHaveTextContent("/settings/groups");
    expect(screen.getByTestId("groups-tab")).toBeInTheDocument();
  });

  it("shows Team as a disabled sidebar item to non-admins", () => {
    mockRole = "Editor";
    renderAt("/settings");
    expect(screen.getByRole("button", { name: "Team" })).toHaveAttribute("aria-disabled", "true");
  });

  it("lets an Admin open Team from the sidebar", () => {
    renderAt("/settings");
    expect(screen.getByRole("button", { name: "Team" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("opens the Groups tab from a direct link", () => {
    renderAt("/settings/groups");
    expect(screen.getByTestId("path")).toHaveTextContent("/settings/groups");
    expect(screen.getByTestId("groups-tab")).toBeInTheDocument();
  });

  it("opens the MCP tab for an Admin", () => {
    renderAt("/settings/mcp");
    expect(screen.getByRole("button", { name: "MCP" })).toBeInTheDocument();
    expect(screen.getByTestId("path")).toHaveTextContent("/settings/mcp");
    expect(screen.getByTestId("mcp-tab")).toBeInTheDocument();
  });

  it("leaves the MCP tab usable for an Admin who is not a super admin", () => {
    renderAt("/settings/mcp");
    expect(screen.queryByTestId("mcp-disabled")).not.toBeInTheDocument();
  });

  /** Their connection belongs in the super admin console, which adds the super-admin tools. */
  it("shows the MCP tab disabled, with the reason, to an Admin who is also a super admin", () => {
    mockIsSuperAdmin = true;
    renderAt("/settings/mcp");
    expect(screen.getByRole("button", { name: "MCP" })).toBeInTheDocument();
    expect(screen.getByTestId("mcp-disabled")).toHaveTextContent(
      "set up MCP from Super Admin → Settings → MCP",
    );
  });

  /** The MCP server refuses anyone else, so the tab is not offered at all. */
  it("hides the MCP tab from every role but Admin", () => {
    mockRole = "Editor";
    renderWithProviders(<ProfilePage />, { route: "/settings" });
    expect(screen.queryByText("MCP")).not.toBeInTheDocument();
  });

  it("falls back to the default tab on a direct MCP link for a non-Admin", () => {
    mockRole = "Reviewer";
    renderAt("/settings/mcp");
    expect(screen.getByTestId("path")).toHaveTextContent(/^\/settings$/);
    expect(screen.queryByTestId("mcp-tab")).not.toBeInTheDocument();
  });

  it("offers Webhooks after API keys, and opens a link to one, with webhooks.admin", async () => {
    mockRole = "Integrations lead";
    mockHasOrganizationAdmin = false;
    mockHasWebhooksAdmin = true;
    renderAt("/settings/webhooks?webhook=7");
    expect(await screen.findByTestId("webhooks-tab")).toBeInTheDocument();
    expect(screen.getByTestId("path")).toHaveTextContent("/settings/webhooks");
    expect(screen.getByTestId("path")).toHaveAttribute("data-search", "?webhook=7");
    const tabs = screen.getAllByRole("button").map((button) => button.textContent);
    expect(tabs.indexOf("Webhooks")).toBe(tabs.indexOf("API keys") + 1);
  });

  it("hides Webhooks without webhooks.admin, whatever the role is called", () => {
    renderAt("/settings");
    expect(screen.queryByText("Webhooks")).not.toBeInTheDocument();
  });

  it("falls back to the default tab on a direct Webhooks link without webhooks.admin", () => {
    renderAt("/settings/webhooks?webhook=7");
    expect(screen.getByTestId("path")).toHaveTextContent(/^\/settings$/);
    expect(screen.getByTestId("profile-tab")).toBeInTheDocument();
    expect(screen.queryByTestId("webhooks-tab")).not.toBeInTheDocument();
  });

  it.each([
    ["without the permission", false],
    ["while the permissions load", true],
  ])("gives the section select no unknown value %s", (_when, isLoading) => {
    mockPermissionsLoading = isLoading;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      renderAt("/settings/webhooks");
      const lines = [...warn.mock.calls, ...error.mock.calls].map((line) => line.join(" "));
      expect(lines.filter((line) => line.includes("out-of-range"))).toEqual([]);
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
  });

  it("keeps a direct Webhooks link while the permissions load", () => {
    mockPermissionsLoading = true;
    renderAt("/settings/webhooks?webhook=7");
    expect(screen.getByTestId("path")).toHaveTextContent("/settings/webhooks");
    expect(screen.getByTestId("path")).toHaveAttribute("data-search", "?webhook=7");
    expect(screen.queryByTestId("webhooks-tab")).not.toBeInTheDocument();
  });

  it("renders without crashing", () => {
    const { container } = renderWithProviders(<ProfilePage />, {
      route: "/settings",
    });
    expect(container).toBeTruthy();
  });

  it("mounts the Roles tab panel without crashing when roles.manage is granted", () => {
    mockHasRolesManage = true;
    renderWithProviders(<ProfilePage />, { route: "/settings" });
    // The tab is offered and the (hidden) panel mounted — the page itself
    // must still render the default profile tab.
    expect(screen.getByText("Roles")).toBeInTheDocument();
    expect(screen.getByTestId("profile-tab")).toBeInTheDocument();
  });
});
