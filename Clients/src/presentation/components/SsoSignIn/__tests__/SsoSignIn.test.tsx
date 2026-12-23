import { screen, act, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import { SsoSignIn } from "../index";

const postMessageFrom = (source: unknown, data: Record<string, unknown>) => {
  const event = new MessageEvent("message", { data, origin: window.location.origin });
  Object.defineProperty(event, "source", { value: source });
  act(() => {
    window.dispatchEvent(event);
  });
};

describe("SsoSignIn", () => {
  const props = {
    provider: "OIDC" as const,
    label: "Sign in with Okta",
    icon: <svg data-testid="icon" />,
    isSubmitting: false,
    setIsSubmitting: vi.fn(),
    onError: vi.fn(),
    buildAuthorizeUrl: vi.fn(
      (attempt: { state: string }, codeChallenge: string) =>
        `https://x.okta.com/authorize?state=${attempt.state}&code_challenge=${codeChallenge}`,
    ),
    organizationId: 3,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows the label", () => {
    renderWithProviders(<SsoSignIn {...props} />);
    expect(screen.getByRole("button", { name: "Sign in with Okta" })).toBeInTheDocument();
  });

  it("opens a popup to the built URL", async () => {
    const popup = { closed: false, location: { href: "about:blank" }, close: vi.fn() };
    const open = vi.spyOn(window, "open").mockImplementation(() => popup as unknown as Window);
    renderWithProviders(<SsoSignIn {...props} />);
    screen.getByRole("button").click();
    expect(open).toHaveBeenCalledWith("about:blank", "_blank", "width=500,height=650");
    await waitFor(() => expect(popup.location.href).toMatch(/^https:\/\/x\.okta\.com\/authorize/));
    const url = new URL(popup.location.href);
    expect(url.searchParams.get("state")).toBe(sessionStorage.getItem("sso_oidc_state"));
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("reports a blocked popup", () => {
    vi.spyOn(window, "open").mockImplementation(() => null);
    renderWithProviders(<SsoSignIn {...props} />);
    screen.getByRole("button").click();
    expect(props.onError).toHaveBeenCalledWith(
      "Popup blocked. Please allow popups for this site and try again.",
    );
    expect(sessionStorage.getItem("sso_oidc_state")).toBeNull();
  });

  it("accepts the provider's result only from its popup", () => {
    const popup = { closed: false, location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockImplementation(() => popup as unknown as Window);
    renderWithProviders(<SsoSignIn {...props} />);
    screen.getByRole("button").click();
    postMessageFrom({}, { type: "OIDC_AUTH_ERROR", error: "injected" });
    postMessageFrom(popup, { type: "MICROSOFT_AUTH_ERROR", error: "wrong provider" });
    expect(props.onError).not.toHaveBeenCalled();
    postMessageFrom(popup, { type: "OIDC_AUTH_ERROR", error: "Sign-in was cancelled." });
    expect(props.onError).toHaveBeenCalledWith("Sign-in was cancelled.");
  });

  it("remembers the organization after a successful sign-in only", async () => {
    const popup = { closed: false, location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockImplementation(() => popup as unknown as Window);
    renderWithProviders(<SsoSignIn {...props} />);
    screen.getByRole("button").click();
    postMessageFrom(popup, { type: "OIDC_AUTH_ERROR", error: "Sign-in was cancelled." });
    expect(localStorage.getItem("vw_sso_last_org")).toBeNull();

    screen.getByRole("button").click();
    postMessageFrom(popup, {
      type: "OIDC_AUTH_SUCCESS",
      session: { id: 1, roleName: "Admin", organizationId: 3, tenantId: "t3", isSuperAdmin: false },
      expirationDate: "2026-12-31",
    });
    await waitFor(() => expect(localStorage.getItem("vw_sso_last_org")).toBe("3"));
  });

  it("is disabled without an organization", () => {
    renderWithProviders(<SsoSignIn {...props} organizationId={undefined} />);
    expect(screen.getByRole("button")).toBeDisabled();
  });
});
