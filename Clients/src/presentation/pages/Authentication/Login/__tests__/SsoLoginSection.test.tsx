import { useState } from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useLocation } from "react-router";
import { server } from "../../../../../test/mocks/server";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import SsoLoginSection from "../SsoLoginSection";

const LAST_ORG_KEY = "vw_sso_last_org";
const NOTICE =
  "If you have access, we've sent your sign-in options to that address. You can also sign in with your password.";

const azure = { tenantId: "t", clientId: "c" };
const oidc = {
  authorizationEndpoint: "https://x.okta.com/oauth2/v1/authorize",
  clientId: "oc",
  scopes: "openid email profile",
  displayName: "Okta",
};

const loginMode = (body: unknown, status = 200) =>
  http.get("*/ssoConfig/login-mode", () => HttpResponse.json({ data: body }, { status }));
const discoverMode = (legacyOrganizations: { id: number; name: string }[] = []) =>
  loginMode({ mode: "discover", legacyOrganizations });

/** check-status answers: organization id -> enabled providers. */
const checkStatus = (enabled: Record<number, { AzureAD?: boolean; OIDC?: boolean }>) =>
  http.get("*/ssoConfig/check-status", ({ request }) => {
    const url = new URL(request.url);
    const provider = url.searchParams.get("provider");
    const organizationId = Number(url.searchParams.get("organizationId"));
    const on = enabled[organizationId]?.[provider as "AzureAD" | "OIDC"];
    if (!on) return HttpResponse.json({ data: { isEnabled: false, hasConfig: false } });
    return HttpResponse.json({
      data:
        provider === "AzureAD"
          ? { isEnabled: true, hasConfig: true, organizationId, ...azure }
          : { isEnabled: true, hasConfig: true, organizationId, ...oidc },
    });
  });

function Harness({ initialEmail = "" }: { initialEmail?: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const location = useLocation();
  return (
    <>
      <span data-testid="search">{location.search}</span>
      <input aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <SsoLoginSection
        email={email}
        isSubmitting={isSubmitting}
        setIsSubmitting={setIsSubmitting}
        onError={() => {}}
      />
    </>
  );
}

const renderSection = (route = "/login", initialEmail = "") =>
  renderWithProviders(<Harness initialEmail={initialEmail} />, { route });

const typeEmail = (value: string) =>
  fireEvent.change(screen.getByLabelText("Email"), { target: { value } });

describe("SsoLoginSection", () => {
  it("renders nothing when single sign-on is off", async () => {
    let asked = false;
    server.use(
      http.get("*/ssoConfig/login-mode", () => {
        asked = true;
        return HttpResponse.json({ message: "Not found" }, { status: 404 });
      }),
    );
    renderSection();
    await waitFor(() => expect(asked).toBe(true));
    await act(async () => {});
    expect(screen.queryByText("or")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue with SSO" })).not.toBeInTheDocument();
  });

  it("shows the Microsoft button in single mode without the email step", async () => {
    server.use(loginMode({ mode: "single", organizationId: 3, providers: { AzureAD: azure } }));
    renderSection();
    expect(
      await screen.findByRole("button", { name: "Sign in with Microsoft" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue with SSO" })).not.toBeInTheDocument();
  });

  it("shows the OIDC button after Continue with SSO when the domain matches", async () => {
    server.use(
      discoverMode(),
      http.post("*/ssoConfig/discover", () =>
        HttpResponse.json({ data: { found: true, organizationId: 4, providers: { OIDC: oidc } } }),
      ),
    );
    renderSection("/login", "jane@acme.com");
    await userEvent.click(await screen.findByRole("button", { name: "Continue with SSO" }));
    expect(await screen.findByRole("button", { name: "Sign in with Okta" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Sign in with Microsoft" }),
    ).not.toBeInTheDocument();
  });

  it("shows the notice and asks for the options email once when nothing matches", async () => {
    const sent: unknown[] = [];
    server.use(
      discoverMode(),
      http.post("*/ssoConfig/discover", () => HttpResponse.json({ data: { found: false } })),
      http.post("*/ssoConfig/send-options", async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ data: {} });
      }),
    );
    renderSection("/login", "jane@acme.com");
    await userEvent.click(await screen.findByRole("button", { name: "Continue with SSO" }));
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    await waitFor(() => expect(sent).toEqual([{ email: "jane@acme.com" }]));
  });

  it("shows nothing new when discovery fails", async () => {
    let sent = false;
    let asked = false;
    server.use(
      discoverMode(),
      http.post("*/ssoConfig/discover", () => {
        asked = true;
        return HttpResponse.json({ message: "Internal server error" }, { status: 500 });
      }),
      http.post("*/ssoConfig/send-options", () => {
        sent = true;
        return HttpResponse.json({ data: {} });
      }),
    );
    renderSection("/login", "jane@acme.com");
    const button = await screen.findByRole("button", { name: "Continue with SSO" });
    await userEvent.click(button);
    await waitFor(() => expect(asked).toBe(true));
    await waitFor(() => expect(button).not.toBeDisabled());
    await act(async () => {});
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    expect(sent).toBe(false);
  });

  it("hides the buttons when the email changes and drops a late answer for the old email", async () => {
    let release!: () => void;
    let calls = 0;
    server.use(
      discoverMode(),
      http.post("*/ssoConfig/discover", async () => {
        calls += 1;
        if (calls === 2) await new Promise<void>((resolve) => (release = resolve));
        return HttpResponse.json({
          data: { found: true, organizationId: 4, providers: { OIDC: oidc } },
        });
      }),
    );
    renderSection("/login", "jane@acme.com");
    await userEvent.click(await screen.findByRole("button", { name: "Continue with SSO" }));
    expect(await screen.findByRole("button", { name: "Sign in with Okta" })).toBeInTheDocument();

    typeEmail("jane@other.com");
    expect(screen.queryByRole("button", { name: "Sign in with Okta" })).not.toBeInTheDocument();

    // A second lookup is still running when the email changes again.
    await userEvent.click(screen.getByRole("button", { name: "Continue with SSO" }));
    await waitFor(() => expect(calls).toBe(2));
    typeEmail("jane@third.com");
    await act(async () => {
      release();
    });
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Sign in with Okta" })).not.toBeInTheDocument();
  });

  it("shows the buttons of the organization named in ?sso_org", async () => {
    server.use(discoverMode(), checkStatus({ 7: { AzureAD: true } }));
    renderSection("/login?sso_org=7");
    expect(
      await screen.findByRole("button", { name: "Sign in with Microsoft" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Continue with SSO" })).not.toBeInTheDocument();
  });

  it("goes from the ?sso_org organization to the email step and drops the parameter", async () => {
    localStorage.setItem(LAST_ORG_KEY, "5");
    server.use(discoverMode(), checkStatus({ 7: { AzureAD: true }, 5: { OIDC: true } }));
    renderSection("/login?sso_org=7&next=x");
    expect(
      await screen.findByRole("button", { name: "Sign in with Microsoft" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Use a different email" }));
    expect(screen.getByRole("button", { name: "Continue with SSO" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Sign in with Microsoft" }),
    ).not.toBeInTheDocument();
    expect(localStorage.getItem(LAST_ORG_KEY)).toBeNull();
    expect(screen.getByTestId("search").textContent).toBe("?next=x");
    // Dropping the parameter does not start the lookup again.
    await act(async () => {});
    expect(screen.getByRole("button", { name: "Continue with SSO" })).toBeInTheDocument();
  });

  it("shows the remembered organization and goes back to the email step on request", async () => {
    localStorage.setItem(LAST_ORG_KEY, "5");
    server.use(discoverMode(), checkStatus({ 5: { OIDC: true } }));
    renderSection();
    expect(await screen.findByRole("button", { name: "Sign in with Okta" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Use a different email" }));
    expect(localStorage.getItem(LAST_ORG_KEY)).toBeNull();
    expect(screen.getByRole("button", { name: "Continue with SSO" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign in with Okta" })).not.toBeInTheDocument();
  });

  it("forgets a remembered organization whose single sign-on is off", async () => {
    localStorage.setItem(LAST_ORG_KEY, "5");
    server.use(discoverMode(), checkStatus({}));
    renderSection();
    expect(await screen.findByRole("button", { name: "Continue with SSO" })).toBeInTheDocument();
    expect(localStorage.getItem(LAST_ORG_KEY)).toBeNull();
  });

  it("reveals the organization list from the legacy link", async () => {
    server.use(
      discoverMode([
        { id: 8, name: "Old Corp" },
        { id: 9, name: "Other Corp" },
      ]),
      checkStatus({ 8: { AzureAD: true } }),
    );
    renderSection();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole("button", { name: "Choose your organization from a list" }),
    );
    fireEvent.mouseDown(screen.getByRole("combobox"));
    await userEvent.click(await screen.findByRole("option", { name: "Old Corp" }));
    expect(
      await screen.findByRole("button", { name: "Sign in with Microsoft" }),
    ).toBeInTheDocument();
  });

  it("ignores a late answer for an organization no longer chosen from the list", async () => {
    let releaseFirst!: () => void;
    server.use(
      discoverMode([
        { id: 8, name: "Old Corp" },
        { id: 9, name: "Other Corp" },
      ]),
      http.get("*/ssoConfig/check-status", async ({ request }) => {
        const url = new URL(request.url);
        const organizationId = Number(url.searchParams.get("organizationId"));
        const provider = url.searchParams.get("provider");
        if (organizationId === 8) await new Promise<void>((resolve) => (releaseFirst = resolve));
        // Old Corp has Microsoft, Other Corp has OIDC.
        const on = organizationId === 8 ? provider === "AzureAD" : provider === "OIDC";
        if (!on) return HttpResponse.json({ data: { isEnabled: false, hasConfig: false } });
        return HttpResponse.json({
          data: { isEnabled: true, hasConfig: true, organizationId, ...azure, ...oidc },
        });
      }),
    );
    renderSection();
    await userEvent.click(
      await screen.findByRole("button", { name: "Choose your organization from a list" }),
    );
    fireEvent.mouseDown(screen.getByRole("combobox"));
    await userEvent.click(await screen.findByRole("option", { name: "Old Corp" }));
    await waitFor(() => expect(releaseFirst).toBeDefined());
    fireEvent.mouseDown(screen.getByRole("combobox"));
    await userEvent.click(await screen.findByRole("option", { name: "Other Corp" }));
    expect(await screen.findByRole("button", { name: "Sign in with Okta" })).toBeInTheDocument();

    await act(async () => {
      releaseFirst();
    });
    await act(async () => {});
    expect(
      screen.queryByRole("button", { name: "Sign in with Microsoft" }),
    ).not.toBeInTheDocument();
  });

  it("shows no OIDC button for an organization whose OIDC discovery failed", async () => {
    server.use(
      discoverMode(),
      http.get("*/ssoConfig/check-status", () =>
        HttpResponse.json({
          data: { isEnabled: false, hasConfig: true, error: "discovery_failed" },
        }),
      ),
    );
    renderSection("/login?sso_org=4");
    expect(await screen.findByRole("button", { name: "Continue with SSO" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sign in with/ })).not.toBeInTheDocument();
  });

  it("hides the OIDC button when the authorization endpoint is not https", async () => {
    server.use(
      loginMode({
        mode: "single",
        organizationId: 3,
        providers: { OIDC: { ...oidc, authorizationEndpoint: "javascript:alert(1)" } },
      }),
    );
    renderSection();
    await waitFor(() => expect(screen.queryByText("or")).not.toBeInTheDocument());
    await act(async () => {});
    expect(screen.queryByRole("button", { name: /Sign in with/ })).not.toBeInTheDocument();
  });

  it("keeps Continue with SSO disabled for an incomplete email", async () => {
    server.use(discoverMode());
    renderSection("/login", "jane@");
    expect(await screen.findByRole("button", { name: "Continue with SSO" })).toBeDisabled();
    typeEmail("jane@acme.com");
    expect(screen.getByRole("button", { name: "Continue with SSO" })).not.toBeDisabled();
  });
});
