import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { setLanguage } from "../../../../../test/i18nHelpers";

vi.mock("../../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ organizationId: 1 }),
}));

const mockGetSsoConfig = vi.fn();
const mockGetDomains = vi.fn();
const mockAddDomain = vi.fn();
const mockVerifyDomain = vi.fn();
const mockRemoveDomain = vi.fn();

vi.mock("../../../../../application/repository/ssoConfig.repository", () => ({
  GetSsoConfig: (...args: any[]) => mockGetSsoConfig(...args),
  GetSsoDomains: (...args: any[]) => mockGetDomains(...args),
  AddSsoDomain: (...args: any[]) => mockAddDomain(...args),
  VerifySsoDomain: (...args: any[]) => mockVerifyDomain(...args),
  RemoveSsoDomain: (...args: any[]) => mockRemoveDomain(...args),
}));

import SsoDomainsSection from "../SsoDomainsSection";

const WARNING =
  "Add and verify your email domain. The organization list on the login page is going away.";

const pending = (overrides: Record<string, unknown> = {}) => ({
  id: 2,
  domain: "acme.co.uk",
  verified: false,
  verifiedAt: null,
  lastCheckAt: null,
  lastCheckError: null,
  recordName: "_verifywise-challenge.acme.co.uk",
  recordValue: "verifywise-domain-verification=3kq",
  ...overrides,
});

const verified = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  domain: "acme.com",
  verified: true,
  verifiedAt: "2026-12-01T10:00:00Z",
  lastCheckAt: "2026-12-01T10:00:00Z",
  lastCheckError: null,
  ...overrides,
});

const rejected = (message: string, status = 400) => Object.assign(new Error(message), { status });

const ssoOn = (provider: "AzureAD" | "OIDC" | null) =>
  mockGetSsoConfig.mockImplementation(async ({ routeUrl }: { routeUrl: string }) => ({
    data: { data: routeUrl.endsWith(provider ?? "none") ? { is_enabled: true } : null },
  }));

describe("SsoDomainsSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetDomains.mockResolvedValue([]);
    ssoOn(null);
  });

  it("shows the empty state", async () => {
    renderWithProviders(<SsoDomainsSection />);
    expect(
      await screen.findByText("No domains yet. Add the domain your people sign in with."),
    ).toBeInTheDocument();
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  });

  it("adds a domain and shows its pending row with the DNS record", async () => {
    const user = userEvent.setup();
    mockAddDomain.mockResolvedValue(
      pending({
        id: 3,
        domain: "acme.com",
        recordName: "_verifywise-challenge.acme.com",
      }),
    );
    renderWithProviders(<SsoDomainsSection />);
    await user.type(await screen.findByLabelText("Domain"), " acme.com ");
    await user.click(screen.getByRole("button", { name: "Add domain" }));
    expect(mockAddDomain).toHaveBeenCalledWith("acme.com");
    const row = await screen.findByTestId("sso-domain-row-acme.com");
    expect(within(row).getByText("Pending")).toBeInTheDocument();
    expect(screen.getByTestId("sso-domain-name-3")).toHaveTextContent(
      "_verifywise-challenge.acme.com",
    );
    expect(screen.getByLabelText("Domain")).toHaveValue("");
  });

  it("shows the server's reason under the field when adding fails", async () => {
    const user = userEvent.setup();
    mockAddDomain.mockRejectedValue(
      rejected("Free email domains can't be used for single sign-on"),
    );
    renderWithProviders(<SsoDomainsSection />);
    await user.type(await screen.findByLabelText("Domain"), "gmail.com");
    await user.click(screen.getByRole("button", { name: "Add domain" }));
    expect(
      await screen.findByText("Free email domains can't be used for single sign-on"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Domain")).toHaveValue("gmail.com");
  });

  it("flips the chip when verification succeeds", async () => {
    const user = userEvent.setup();
    mockGetDomains.mockResolvedValue([pending()]);
    mockVerifyDomain.mockResolvedValue({
      ...verified({ id: 2, domain: "acme.co.uk" }),
      result: "verified",
    });
    renderWithProviders(<SsoDomainsSection />);
    const row = await screen.findByTestId("sso-domain-row-acme.co.uk");
    await user.click(within(row).getByRole("button", { name: "Verify acme.co.uk" }));
    await waitFor(() => expect(within(row).getByText("Verified")).toBeInTheDocument());
    expect(mockVerifyDomain).toHaveBeenCalledWith(2);
    expect(within(row).queryByText("Pending")).not.toBeInTheDocument();
    expect(screen.queryByTestId("sso-domain-name-2")).not.toBeInTheDocument();
  });

  it("explains a domain held by another organization", async () => {
    const user = userEvent.setup();
    mockGetDomains.mockResolvedValue([pending()]);
    mockVerifyDomain.mockResolvedValue({
      ...pending({ lastCheckAt: new Date().toISOString(), lastCheckError: "taken" }),
      result: "taken",
    });
    renderWithProviders(<SsoDomainsSection />);
    const row = await screen.findByTestId("sso-domain-row-acme.co.uk");
    await user.click(within(row).getByRole("button", { name: "Verify acme.co.uk" }));
    expect(
      await screen.findByText(/another organization has verified this domain\./),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Another organization has verified acme.co.uk. Single sign-on by that domain no longer reaches this organization.",
      ),
    ).toBeInTheDocument();
  });

  it("shows the last check outcome for a missing record", async () => {
    mockGetDomains.mockResolvedValue([
      pending({ lastCheckAt: new Date().toISOString(), lastCheckError: "not_found" }),
    ]);
    renderWithProviders(<SsoDomainsSection />);
    expect(await screen.findByText(/Last checked .*: record not found\./)).toBeInTheDocument();
  });

  it("removes a domain after the confirmation", async () => {
    const user = userEvent.setup();
    mockGetDomains.mockResolvedValue([verified()]);
    mockRemoveDomain.mockResolvedValue(undefined);
    renderWithProviders(<SsoDomainsSection />);
    const row = await screen.findByTestId("sso-domain-row-acme.com");
    await user.click(within(row).getByRole("button", { name: "Remove acme.com" }));
    expect(
      await screen.findByText(
        "People on this domain will no longer find single sign-on from their email. They can still sign in with a password.",
      ),
    ).toBeInTheDocument();
    expect(mockRemoveDomain).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(mockRemoveDomain).toHaveBeenCalledWith(1));
    await waitFor(() =>
      expect(screen.queryByTestId("sso-domain-row-acme.com")).not.toBeInTheDocument(),
    );
  });

  it("warns only while single sign-on is on and no domain is verified", async () => {
    ssoOn("OIDC");
    mockGetDomains.mockResolvedValue([pending()]);
    const first = renderWithProviders(<SsoDomainsSection />);
    expect(await screen.findByText(WARNING)).toBeInTheDocument();
    first.unmount();

    mockGetDomains.mockResolvedValue([verified()]);
    const second = renderWithProviders(<SsoDomainsSection />);
    await screen.findByText("acme.com");
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
    second.unmount();

    ssoOn(null);
    mockGetDomains.mockResolvedValue([pending()]);
    renderWithProviders(<SsoDomainsSection />);
    await screen.findByText("acme.co.uk");
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  });

  it("words the last check time in the interface language", async () => {
    await setLanguage("de", true);
    try {
      mockGetDomains.mockResolvedValue([
        pending({
          lastCheckAt: new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString(),
          lastCheckError: "not_found",
        }),
      ]);
      renderWithProviders(<SsoDomainsSection />);
      expect(await screen.findByText(/Zuletzt geprüft vor 3 Tagen:/)).toBeInTheDocument();
    } finally {
      await setLanguage("en", true);
    }
  });
});
