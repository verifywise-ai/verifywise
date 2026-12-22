import { screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { startSsoAttempt } from "../../../../../application/utils/ssoAttempt";
import OidcCallback from "../index";

const mockLoginOidc = vi.fn();
vi.mock("../../../../../application/repository/user.repository", async () => {
  const actual = await vi.importActual("../../../../../application/repository/user.repository");
  return { ...actual, loginOidc: (...args: unknown[]) => mockLoginOidc(...args) };
});

const mockStartSession = vi.fn();
vi.mock("../../../../../application/utils/clearSession", async () => {
  const actual = await vi.importActual("../../../../../application/utils/clearSession");
  return { ...actual, startSession: (...args: unknown[]) => mockStartSession(...args) };
});

const mockTakeReturn = vi.fn();
vi.mock("../../../../../application/utils/mcpAuthorizeReturn", () => ({
  takeMcpAuthorizationReturn: () => mockTakeReturn(),
}));

const mockNavigate = vi.fn();
vi.mock("react-router", async () => {
  const actual = await vi.importActual("react-router");
  return { ...actual, useNavigate: () => mockNavigate };
});

const route = (params: Record<string, string>) =>
  `/auth/oidc/callback?${new URLSearchParams(params)}`;

describe("OIDC sign-in callback", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.clearAllMocks();
    mockTakeReturn.mockReturnValue(null);
  });

  it("redeems the code with state, iss, verifier and nonce when the state matches", async () => {
    const attempt = startSsoAttempt("OIDC", 4);
    mockLoginOidc.mockResolvedValue({ status: 202, data: { data: { token: "jwt" } } });
    renderWithProviders(<OidcCallback />, {
      route: route({ code: "c", state: attempt.state, iss: "https://x.okta.com" }),
    });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/"));
    expect(mockLoginOidc).toHaveBeenCalledWith({
      code: "c",
      state: attempt.state,
      iss: "https://x.okta.com",
      organizationId: 4,
      redirectUri: `${window.location.origin}/auth/oidc/callback`,
      codeVerifier: attempt.codeVerifier,
      nonce: attempt.nonce,
    });
    expect(mockStartSession).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ id: 1, organizationId: 1 }),
    );
  });

  it("goes back to the pending MCP authorization after success", async () => {
    const attempt = startSsoAttempt("OIDC", 4);
    mockTakeReturn.mockReturnValue("/mcp/authorize?x=1");
    mockLoginOidc.mockResolvedValue({ status: 200, data: { data: { token: "jwt" } } });
    renderWithProviders(<OidcCallback />, { route: route({ code: "c", state: attempt.state }) });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/mcp/authorize?x=1"));
    expect(mockLoginOidc.mock.calls[0][0].iss).toBeUndefined();
  });

  it("refuses a state that does not match and never calls the server", async () => {
    startSsoAttempt("OIDC", 4);
    renderWithProviders(<OidcCallback />, { route: route({ code: "c", state: "attacker" }) });
    expect(
      await screen.findByText("This sign-in could not be verified. Please start it again."),
    ).toBeInTheDocument();
    expect(mockLoginOidc).not.toHaveBeenCalled();
  });

  it("refuses when no attempt is stored", async () => {
    renderWithProviders(<OidcCallback />, { route: route({ code: "c", state: "s" }) });
    expect(
      await screen.findByText("This sign-in could not be verified. Please start it again."),
    ).toBeInTheDocument();
    expect(mockLoginOidc).not.toHaveBeenCalled();
  });

  it("shows a fixed sentence for a provider error, not its description", async () => {
    const attempt = startSsoAttempt("OIDC", 4);
    renderWithProviders(<OidcCallback />, {
      route: route({
        error: "access_denied",
        error_description: "<b>evil</b>",
        state: attempt.state,
      }),
    });
    expect(await screen.findByText("Sign-in was cancelled.")).toBeInTheDocument();
    expect(screen.queryByText(/evil/)).not.toBeInTheDocument();
  });
});
