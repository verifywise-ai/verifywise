import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../../../test/renderWithProviders";

vi.mock("../../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ organizationId: 1 }),
}));

const mockGetSsoConfig = vi.fn();
const mockUpdateSsoConfig = vi.fn();
const mockToggleSsoStatus = vi.fn();

vi.mock("../../../../../application/repository/ssoConfig.repository", () => ({
  GetSsoConfig: (...args: any[]) => mockGetSsoConfig(...args),
  UpdateSsoConfig: (...args: any[]) => mockUpdateSsoConfig(...args),
  ToggleSsoStatus: (...args: any[]) => mockToggleSsoStatus(...args),
}));

import OidcConfigSection from "../OidcConfigSection";

const savedConfig = {
  data: {
    data: {
      config_data: {
        issuer_url: "https://acme.okta.com/oauth2/default",
        client_id: "0oa123",
        client_secret: "********",
        display_name: "Okta",
        scopes: "groups",
        groups_claim: "groups",
        role_mappings: [{ group: "vw-admins", role: "Admin" }],
        default_role: "Reviewer",
      },
      is_enabled: false,
    },
  },
};

describe("OidcConfigSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSsoConfig.mockResolvedValue({ data: { data: null } });
    mockUpdateSsoConfig.mockResolvedValue({});
    mockToggleSsoStatus.mockResolvedValue({});
  });

  it("loads the saved config and shows a masked secret", async () => {
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    renderWithProviders(<OidcConfigSection />);
    await waitFor(() => {
      expect(screen.getByDisplayValue("https://acme.okta.com/oauth2/default")).toBeInTheDocument();
    });
    expect(mockGetSsoConfig).toHaveBeenCalledWith({ routeUrl: "ssoConfig?provider=OIDC" });
    expect(screen.getByDisplayValue("********")).toBeInTheDocument();
    expect(screen.getByDisplayValue("vw-admins")).toBeInTheDocument();
  });

  it("sends the masked secret unchanged when it was not edited", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    await waitFor(() => expect(mockUpdateSsoConfig).toHaveBeenCalled());
    const call = mockUpdateSsoConfig.mock.calls[0][0];
    expect(call.routeUrl).toBe("ssoConfig?provider=OIDC");
    expect(call.body).toMatchObject({
      issuer_url: "https://acme.okta.com/oauth2/default",
      client_id: "0oa123",
      client_secret: "********",
      display_name: "Okta",
      groups_claim: "groups",
      role_mappings: [{ group: "vw-admins", role: "Admin" }],
      default_role: "Reviewer",
    });
  });

  it("adds and removes mapping rows", async () => {
    const user = userEvent.setup();
    renderWithProviders(<OidcConfigSection />);
    await screen.findByText("Add mapping");
    expect(screen.queryAllByLabelText("Group name")).toHaveLength(0);
    await user.click(screen.getByText("Add mapping"));
    await user.click(screen.getByText("Add mapping"));
    expect(screen.getAllByLabelText("Group name")).toHaveLength(2);
    await user.click(screen.getAllByRole("button", { name: "Remove mapping" })[0]);
    expect(screen.getAllByLabelText("Group name")).toHaveLength(1);
  });

  it("blocks save with an empty issuer URL", async () => {
    const user = userEvent.setup();
    renderWithProviders(<OidcConfigSection />);
    await screen.findByText("Add mapping");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    expect(await screen.findByText("Issuer URL is required")).toBeInTheDocument();
    expect(mockUpdateSsoConfig).not.toHaveBeenCalled();
  });

  it("shows the server message in an inline alert", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    mockUpdateSsoConfig.mockRejectedValue(
      new Error("The discovery document names a different issuer than the one configured"),
    );
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    expect(
      await screen.findByText(
        "The discovery document names a different issuer than the one configured",
      ),
    ).toBeInTheDocument();
  });

  it("disables the enable switch until a config is saved", async () => {
    renderWithProviders(<OidcConfigSection />);
    await screen.findByText("Add mapping");
    expect(screen.getByRole("switch", { name: "Enable OpenID Connect sign-in" })).toBeDisabled();
  });

  it("enables sign-in for a saved config", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    const toggle = screen.getByRole("switch", { name: "Enable OpenID Connect sign-in" });
    expect(toggle).toBeEnabled();
    await user.click(toggle);
    await waitFor(() =>
      expect(mockToggleSsoStatus).toHaveBeenCalledWith({
        routeUrl: "ssoConfig/enable?provider=OIDC",
        body: {},
      }),
    );
  });

  it("shows the redirect URI", async () => {
    renderWithProviders(<OidcConfigSection />);
    await screen.findByText("Add mapping");
    expect(
      screen.getByDisplayValue(`${window.location.origin}/auth/oidc/callback`),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy redirect URI" })).toBeInTheDocument();
  });
});
