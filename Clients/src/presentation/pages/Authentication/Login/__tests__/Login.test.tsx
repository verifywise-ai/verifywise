import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { queryClient } from "../../../../../application/config/queryClient";
import Login from "../index";

const mockLoginUser = vi.fn();
const mockSelectLoginOrganization = vi.fn();
const mockVerifyMfaLogin = vi.fn();
vi.mock("../../../../../application/repository/user.repository", async () => {
  const actual = await vi.importActual("../../../../../application/repository/user.repository");
  return {
    ...actual,
    loginUser: (...args: unknown[]) => mockLoginUser(...args),
    selectLoginOrganization: (...args: unknown[]) => mockSelectLoginOrganization(...args),
    verifyMfaLogin: (...args: unknown[]) => mockVerifyMfaLogin(...args),
  };
});

// Mock the SVG import used by Login
vi.mock("../../../../assets/imgs/background-grid.svg", () => ({
  ReactComponent: () => <svg data-testid="bg-svg" />,
}));

// Mock navigate
const mockNavigate = vi.fn();
vi.mock("react-router", async () => {
  const actual = await vi.importActual("react-router");
  return { ...actual, useNavigate: () => mockNavigate };
});

describe("Login Page", () => {
  beforeEach(() => {
    mockNavigate.mockClear();
  });

  it("renders the login form with email and password fields", () => {
    renderWithProviders(<Login />, { route: "/login" });

    expect(screen.getByText("Verify", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("Wise")).toBeInTheDocument();
    expect(screen.getByText("Log in to your account")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("name.surname@companyname.com")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Enter your password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
  });

  it("fills in the email and shows the notice after joining with an MFA account", () => {
    renderWithProviders(<Login />, {
      route: "/login",
      routeState: {
        email: "priya@x.io",
        notice: "You joined the organization. Sign in to continue.",
      },
    });

    expect(screen.getByDisplayValue("priya@x.io")).toBeInTheDocument();
    expect(
      screen.getByText("You joined the organization. Sign in to continue."),
    ).toBeInTheDocument();
  });

  it("renders 'Forgot password' link", () => {
    renderWithProviders(<Login />, { route: "/login" });

    expect(screen.getByText("Forgot password")).toBeInTheDocument();
  });

  it("navigates to /forgot-password when 'Forgot password' is clicked", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Login />, { route: "/login" });

    await user.click(screen.getByText("Forgot password"));

    expect(mockNavigate).toHaveBeenCalledWith("/forgot-password", expect.anything());
  });

  it("starts the session with an empty query cache", async () => {
    // Data cached in this tab before (an earlier session that was never
    // logged out) must not show for the user who signs in now.
    queryClient.setQueryData(["projects"], [{ id: 1, name: "Previous user's project" }]);
    mockLoginUser.mockResolvedValue({
      status: 202,
      data: { data: { token: "new-token", onboarding_status: "completed" } },
    });
    const user = userEvent.setup();
    const { store } = renderWithProviders(<Login />, { route: "/login" });

    await user.type(screen.getByPlaceholderText("name.surname@companyname.com"), "a@b.com");
    await user.type(screen.getByPlaceholderText("Enter your password"), "Password#1");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/"));
    expect(store.getState().auth.authToken).toBe("new-token");
    expect(queryClient.getQueryData(["projects"])).toBeUndefined();
  });

  describe("a user in several organizations", () => {
    const selection = {
      status: 202,
      data: {
        data: {
          requiresOrganizationSelection: true,
          organizations: [
            { id: 4, name: "Acme", role_name: "Admin" },
            { id: 7, name: "Globex", role_name: "Editor" },
          ],
          selectionToken: "selection-token",
        },
      },
    };

    const signIn = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.type(screen.getByPlaceholderText("name.surname@companyname.com"), "a@b.com");
      await user.type(screen.getByPlaceholderText("Enter your password"), "Password#1");
      await user.click(screen.getByRole("button", { name: /sign in/i }));
    };

    beforeEach(() => {
      mockLoginUser.mockReset();
      mockSelectLoginOrganization.mockReset();
      mockLoginUser.mockResolvedValue(selection);
    });

    it("asks for an organization instead of starting a session", async () => {
      const user = userEvent.setup();
      const { store } = renderWithProviders(<Login />, { route: "/login" });

      await signIn(user);

      expect(await screen.findByText("Choose an organization")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /continue/i })).toBeDisabled();
      expect(store.getState().auth.authToken).toBeFalsy();
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it("starts the session for the chosen organization", async () => {
      mockSelectLoginOrganization.mockResolvedValue({
        status: 202,
        data: { data: { token: "globex-token", onboarding_status: "completed" } },
      });
      const user = userEvent.setup();
      const { store } = renderWithProviders(<Login />, { route: "/login" });

      await signIn(user);
      await user.click(await screen.findByRole("combobox"));
      await user.click(await screen.findByRole("option", { name: "Globex (Editor)" }));
      await user.click(screen.getByRole("button", { name: /continue/i }));

      expect(mockSelectLoginOrganization).toHaveBeenCalledWith({
        selectionToken: "selection-token",
        organizationId: 7,
      });
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/"));
      expect(store.getState().auth.authToken).toBe("globex-token");
    });

    it("goes back to sign in when the selection has expired", async () => {
      mockSelectLoginOrganization.mockRejectedValue({ status: 406, message: "Token expired" });
      const user = userEvent.setup();
      renderWithProviders(<Login />, { route: "/login" });

      await signIn(user);
      await user.click(await screen.findByRole("combobox"));
      await user.click(await screen.findByRole("option", { name: "Acme (Admin)" }));
      await user.click(screen.getByRole("button", { name: /continue/i }));

      expect(
        await screen.findByText("Your sign-in expired. Please sign in again."),
      ).toBeInTheDocument();
      expect(screen.getByText("Log in to your account")).toBeInTheDocument();
      expect(mockNavigate).not.toHaveBeenCalled();
    });
  });

  describe("a user with TOTP MFA enabled", () => {
    beforeEach(() => {
      mockLoginUser.mockReset();
      mockVerifyMfaLogin.mockReset();
      mockLoginUser.mockResolvedValue({
        status: 202,
        data: { data: { requiresMfa: true, mfaToken: "mfa-challenge-token" } },
      });
    });

    it("prompts for a TOTP code and starts the session after verification", async () => {
      mockVerifyMfaLogin.mockResolvedValue({
        status: 202,
        data: { data: { token: "mfa-session-token", onboarding_status: "completed" } },
      });
      const user = userEvent.setup();
      const { store } = renderWithProviders(<Login />, { route: "/login" });

      await user.type(screen.getByPlaceholderText("name.surname@companyname.com"), "a@b.com");
      await user.type(screen.getByPlaceholderText("Enter your password"), "Password#1");
      await user.click(screen.getByRole("button", { name: /sign in/i }));

      expect(await screen.findByText("Two-factor authentication")).toBeInTheDocument();
      expect(store.getState().auth.authToken).toBeFalsy();

      await user.type(screen.getByPlaceholderText("123456"), "123456");
      await user.click(screen.getByRole("button", { name: /^verify$/i }));

      expect(mockVerifyMfaLogin).toHaveBeenCalledWith({
        mfaToken: "mfa-challenge-token",
        code: "123456",
      });
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/"));
      expect(store.getState().auth.authToken).toBe("mfa-session-token");
    });

    it("shows an error and does not start a session on an invalid TOTP code", async () => {
      mockVerifyMfaLogin.mockRejectedValue({ status: 401, message: "Invalid code" });
      const user = userEvent.setup();
      const { store } = renderWithProviders(<Login />, { route: "/login" });

      await user.type(screen.getByPlaceholderText("name.surname@companyname.com"), "a@b.com");
      await user.type(screen.getByPlaceholderText("Enter your password"), "Password#1");
      await user.click(screen.getByRole("button", { name: /sign in/i }));
      await user.type(await screen.findByPlaceholderText("123456"), "000000");
      await user.click(screen.getByRole("button", { name: /^verify$/i }));

      expect(await screen.findByText("Invalid code")).toBeInTheDocument();
      expect(store.getState().auth.authToken).toBeFalsy();
      expect(mockNavigate).not.toHaveBeenCalled();
    });
  });
});

describe("Login page single sign-on buttons", () => {
  const orgs = [
    { id: 1, name: "Microsoft only", providers: { AzureAD: true, OIDC: false } },
    { id: 2, name: "Okta only", providers: { AzureAD: false, OIDC: true } },
    { id: 3, name: "Both", providers: { AzureAD: true, OIDC: true } },
    { id: 4, name: "Broken Okta", providers: { AzureAD: false, OIDC: true } },
    { id: 5, name: "Hostile", providers: { AzureAD: false, OIDC: true } },
    { id: 6, name: "Second Okta", providers: { AzureAD: false, OIDC: true } },
  ];
  let check: ReturnType<typeof vi.fn>;

  const chooseOrg = async (name: string) => {
    const select = await screen.findByRole("combobox");
    await waitFor(() => expect(select).not.toHaveAttribute("aria-disabled", "true"));
    fireEvent.mouseDown(select);
    await userEvent.click(await screen.findByRole("option", { name }));
  };

  const renderLogin = async () => {
    vi.resetModules();
    check = vi.fn(async (orgId: number, provider: string) => {
      if (provider === "AzureAD") {
        return {
          isEnabled: true,
          hasConfig: true,
          organizationId: orgId,
          tenantId: "t",
          clientId: "c",
        };
      }
      if (orgId === 4) return { isEnabled: false, hasConfig: true, error: "discovery_failed" };
      if (orgId === 5) {
        return {
          isEnabled: true,
          hasConfig: true,
          organizationId: orgId,
          authorizationEndpoint: "javascript:alert(1)",
          clientId: "oc",
          scopes: "openid",
          displayName: "Okta",
        };
      }
      return {
        isEnabled: true,
        hasConfig: true,
        organizationId: orgId,
        authorizationEndpoint: "https://x.okta.com/oauth2/v1/authorize",
        clientId: "oc",
        scopes: "openid email profile",
        displayName: "Okta",
      };
    });
    vi.doMock("../../../../../application/hooks/useSsoFeatureEnabled", () => ({
      useSsoFeatureEnabled: () => true,
    }));
    vi.doMock("../../../../../application/repository/ssoConfig.repository", () => ({
      GetSsoOrgProviders: vi.fn().mockResolvedValue(orgs),
      CheckSsoStatus: check,
    }));
    const { default: FreshLogin } = await import("../index");
    const { renderWithProviders: render } = await import("../../../../../test/renderWithProviders");
    render(<FreshLogin />, { route: "/login" });
  };

  afterEach(() => {
    vi.doUnmock("../../../../../application/hooks/useSsoFeatureEnabled");
    vi.doUnmock("../../../../../application/repository/ssoConfig.repository");
  });

  it("shows only the OIDC button for an organization with OIDC", async () => {
    await renderLogin();
    await chooseOrg("Okta only");
    expect(await screen.findByRole("button", { name: "Sign in with Okta" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Sign in with Microsoft" }),
    ).not.toBeInTheDocument();
  });

  it("shows only the Microsoft button for an organization with Microsoft", async () => {
    await renderLogin();
    await chooseOrg("Microsoft only");
    expect(
      await screen.findByRole("button", { name: "Sign in with Microsoft" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign in with Okta" })).not.toBeInTheDocument();
  });

  it("shows both buttons for an organization with both", async () => {
    await renderLogin();
    await chooseOrg("Both");
    expect(await screen.findByRole("button", { name: "Sign in with Okta" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in with Microsoft" })).toBeInTheDocument();
  });

  const expectNoOidcButton = async (orgName: string, orgId: number) => {
    await renderLogin();
    await chooseOrg(orgName);
    await waitFor(() => expect(check).toHaveBeenCalledWith(orgId, "OIDC"));
    // Let the settled check-status result reach the component.
    await act(async () => {
      await check.mock.results[check.mock.results.length - 1].value;
    });
    expect(
      screen.queryByRole("button", { name: /Sign in with|not configured/i }),
    ).not.toBeInTheDocument();
  };

  it("ignores a late status answer for an organization that is no longer selected", async () => {
    await renderLogin();
    const oidcStatus = (orgId: number, host: string) => ({
      isEnabled: true,
      hasConfig: true,
      organizationId: orgId,
      authorizationEndpoint: `https://${host}.okta.com/oauth2/v1/authorize`,
      clientId: "oc",
      scopes: "openid email profile",
      displayName: "Okta",
    });
    let releaseFirst!: () => void;
    check.mockImplementation(
      (orgId: number) =>
        new Promise((resolve) => {
          if (orgId === 2) releaseFirst = () => resolve(oidcStatus(2, "first"));
          else resolve(oidcStatus(6, "second"));
        }),
    );
    sessionStorage.clear();
    const popup = { closed: false, location: { href: "about:blank" }, close: vi.fn() };
    vi.spyOn(window, "open").mockImplementation(() => popup as unknown as Window);

    await chooseOrg("Okta only");
    await waitFor(() => expect(check).toHaveBeenCalledWith(2, "OIDC"));
    await chooseOrg("Second Okta");
    expect(await screen.findByRole("button", { name: "Sign in with Okta" })).toBeInTheDocument();

    // The first organization's answer arrives last and must be dropped.
    await act(async () => {
      releaseFirst();
    });
    screen.getByRole("button", { name: "Sign in with Okta" }).click();

    await waitFor(() => expect(popup.location.href).toMatch(/^https:\/\/second\.okta\.com\//));
    expect(sessionStorage.getItem("sso_oidc_organization_id")).toBe("6");
    vi.restoreAllMocks();
  });

  it("hides the OIDC button when discovery failed", () => expectNoOidcButton("Broken Okta", 4));

  it("hides the OIDC button when the authorization endpoint is not https", () =>
    expectNoOidcButton("Hostile", 5));
});
