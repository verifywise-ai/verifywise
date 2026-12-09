import { act, screen, waitFor } from "@testing-library/react";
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

const NOT_SAVED = "Some changes are not saved yet. Save again to keep them.";

/** A rejected request as the repository throws it: message and HTTP status. */
const rejected = (message: string, status = 400) => Object.assign(new Error(message), { status });

describe("OidcConfigSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSsoConfig.mockResolvedValue({ data: { data: null } });
    mockUpdateSsoConfig.mockResolvedValue({});
    mockToggleSsoStatus.mockResolvedValue({});
  });

  it("loads the saved config and keeps the secret field empty", async () => {
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    renderWithProviders(<OidcConfigSection />);
    await waitFor(() => {
      expect(screen.getByDisplayValue("https://acme.okta.com/oauth2/default")).toBeInTheDocument();
    });
    expect(mockGetSsoConfig).toHaveBeenCalledWith({ routeUrl: "ssoConfig?provider=OIDC" });
    expect(screen.queryByDisplayValue("********")).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("Saved. Leave blank to keep it.")).toHaveValue("");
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

  it("sends exactly the typed secret", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.type(screen.getByPlaceholderText("Saved. Leave blank to keep it."), "newsecret");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    await waitFor(() => expect(mockUpdateSsoConfig).toHaveBeenCalled());
    expect(mockUpdateSsoConfig.mock.calls[0][0].body.client_secret).toBe("newsecret");
  });

  it("sends the masked secret when a typed secret is cleared again", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    const field = screen.getByPlaceholderText("Saved. Leave blank to keep it.");
    await user.type(field, "abc");
    await user.clear(field);
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    await waitFor(() => expect(mockUpdateSsoConfig).toHaveBeenCalled());
    expect(mockUpdateSsoConfig.mock.calls[0][0].body.client_secret).toBe("********");
  });

  it("treats a whitespace-only secret as blank on a first-time config", async () => {
    const user = userEvent.setup();
    renderWithProviders(<OidcConfigSection />);
    await screen.findByText("Add mapping");
    await user.type(screen.getByLabelText(/Issuer URL/), "https://acme.okta.com");
    await user.type(screen.getByLabelText(/Client ID/), "0oa1");
    await user.type(screen.getByPlaceholderText("Enter the client secret"), "   ");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    expect(await screen.findByText("Client secret is required")).toBeInTheDocument();
    expect(mockUpdateSsoConfig).not.toHaveBeenCalled();
  });

  it("sends the masked secret for a whitespace-only secret on a saved config", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.type(screen.getByPlaceholderText("Saved. Leave blank to keep it."), "   ");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    await waitFor(() => expect(mockUpdateSsoConfig).toHaveBeenCalled());
    expect(mockUpdateSsoConfig.mock.calls[0][0].body.client_secret).toBe("********");
  });

  it("trims a typed secret", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.type(screen.getByPlaceholderText("Saved. Leave blank to keep it."), "  abc  ");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    await waitFor(() => expect(mockUpdateSsoConfig).toHaveBeenCalled());
    expect(mockUpdateSsoConfig.mock.calls[0][0].body.client_secret).toBe("abc");
  });

  it("shows an empty form without an error on 404", async () => {
    mockGetSsoConfig.mockRejectedValue(Object.assign(new Error("not found"), { status: 404 }));
    renderWithProviders(<OidcConfigSection />);
    await screen.findByText("Add mapping");
    expect(
      screen.queryByText(/Could not load the OpenID Connect settings/),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save configuration" })).toBeEnabled();
  });

  it("shows an error and disables save when loading fails", async () => {
    mockGetSsoConfig.mockRejectedValue(Object.assign(new Error("boom"), { status: 500 }));
    renderWithProviders(<OidcConfigSection />);
    expect(
      await screen.findByText(/Could not load the OpenID Connect settings/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save configuration" })).toBeDisabled();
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
      rejected("The discovery document names a different issuer than the one configured"),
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
      expect(mockToggleSsoStatus).toHaveBeenCalledWith(
        { routeUrl: "ssoConfig/enable?provider=OIDC", body: {} },
        { suppressGlobalErrorToast: true },
      ),
    );
  });

  it("clears a field's required error as soon as it is filled in", async () => {
    const user = userEvent.setup();
    renderWithProviders(<OidcConfigSection />);
    await screen.findByText("Add mapping");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    expect(await screen.findByText("Issuer URL is required")).toBeInTheDocument();
    expect(screen.getByText("Client ID is required")).toBeInTheDocument();
    expect(screen.getByText("Client secret is required")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Issuer URL/), "https://acme.okta.com");
    expect(screen.queryByText("Issuer URL is required")).not.toBeInTheDocument();
    // Fields not yet edited keep their errors.
    expect(screen.getByText("Client ID is required")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Client ID/), "0oa1");
    await user.type(screen.getByPlaceholderText("Enter the client secret"), "s3cret");
    expect(screen.queryByText("Client ID is required")).not.toBeInTheDocument();
    expect(screen.queryByText("Client secret is required")).not.toBeInTheDocument();
  });

  it("keeps the mapping error while an empty group remains", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByText("Add mapping"));
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    expect(await screen.findByText("Every mapping needs a group name")).toBeInTheDocument();
    // Editing the other, already valid mapping does not fix the empty one.
    await user.type(screen.getAllByLabelText("Group name")[0], "-team");
    expect(screen.getByText("Every mapping needs a group name")).toBeInTheDocument();
  });

  it("keeps the button label error while the label is still too long", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    const label = screen.getByLabelText(/Button label/);
    await user.clear(label);
    await user.type(label, "x".repeat(45));
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    const message = "Button label must be 40 characters or fewer";
    expect(await screen.findByText(message)).toBeInTheDocument();
    await user.type(label, "{Backspace}");
    expect(screen.getByText(message)).toBeInTheDocument();
    await user.type(label, "{Backspace}{Backspace}{Backspace}{Backspace}");
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    expect(mockUpdateSsoConfig).not.toHaveBeenCalled();
  });

  it("turns a failed save's reason into a not-saved notice once the form is edited", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    mockUpdateSsoConfig.mockRejectedValue(
      rejected("The issuer URL must be a public HTTPS address"),
    );
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    expect(
      await screen.findByText("The issuer URL must be a public HTTPS address"),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Issuer URL/), "/v1");
    expect(
      screen.queryByText("The issuer URL must be a public HTTPS address"),
    ).not.toBeInTheDocument();
    expect(screen.getByText(NOT_SAVED)).toBeInTheDocument();
  });

  it("uses the fallback text for a rejection with no message in its body", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    mockUpdateSsoConfig.mockRejectedValue(rejected("Request failed with status code 400", 400));
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    expect(await screen.findByText("Could not save the configuration")).toBeInTheDocument();
    expect(screen.queryByText("Request failed with status code 400")).not.toBeInTheDocument();
  });

  it("says edits made while a successful save was in flight are not saved", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    let succeed: (value: unknown) => void = () => {};
    mockUpdateSsoConfig.mockImplementation(() => new Promise((resolve) => (succeed = resolve)));
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    await waitFor(() => expect(mockUpdateSsoConfig).toHaveBeenCalled());
    await user.type(screen.getByLabelText(/Extra scopes/), " offline_access");
    await act(async () => succeed({}));
    expect(screen.getByText(NOT_SAVED)).toBeInTheDocument();
  });

  it("shows nothing after a save with no edits in flight", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    await waitFor(() => expect(mockUpdateSsoConfig).toHaveBeenCalled());
    expect(screen.queryByText(NOT_SAVED)).not.toBeInTheDocument();
  });

  it("shows a failed enable in the enable card", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    mockToggleSsoStatus.mockRejectedValue(rejected("Save the configuration first"));
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("switch", { name: "Enable OpenID Connect sign-in" }));
    const message = await screen.findByText("Save the configuration first");
    // Rendered after the switch, in the same card.
    const toggle = screen.getByRole("switch", { name: "Enable OpenID Connect sign-in" });
    expect(toggle.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the generic message for a server or network failure", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    mockUpdateSsoConfig.mockRejectedValueOnce(rejected("Request failed with status code 500", 500));
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    expect(
      await screen.findByText("An error occurred. Please try again later"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Request failed with status code 500")).not.toBeInTheDocument();

    // No status at all: the request never got an answer.
    mockToggleSsoStatus.mockRejectedValueOnce(new Error("Network Error"));
    await user.click(screen.getByRole("switch", { name: "Enable OpenID Connect sign-in" }));
    await waitFor(() =>
      expect(screen.getAllByText("An error occurred. Please try again later")).toHaveLength(2),
    );
    expect(screen.queryByText("Network Error")).not.toBeInTheDocument();
  });

  it("clears a failed enable's message when the configuration is saved", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    mockToggleSsoStatus.mockRejectedValue(rejected("Save the configuration first"));
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("switch", { name: "Enable OpenID Connect sign-in" }));
    expect(await screen.findByText("Save the configuration first")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    await waitFor(() =>
      expect(screen.queryByText("Save the configuration first")).not.toBeInTheDocument(),
    );
  });

  it("says the save failed, without its stale reason, when the form was edited meanwhile", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    let fail: (error: Error) => void = () => {};
    mockUpdateSsoConfig.mockImplementation(() => new Promise((_, reject) => (fail = reject)));
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    await waitFor(() => expect(mockUpdateSsoConfig).toHaveBeenCalled());
    // Adding a mapping counts as an edit too.
    await user.click(screen.getByText("Add mapping"));
    await act(async () => fail(rejected("The issuer URL must be a public HTTPS address")));
    expect(
      screen.queryByText("The issuer URL must be a public HTTPS address"),
    ).not.toBeInTheDocument();
    expect(screen.getByText(NOT_SAVED)).toBeInTheDocument();
  });

  it("turns a failed save's reason into a not-saved notice when a mapping is added", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    mockUpdateSsoConfig.mockRejectedValue(
      rejected("The issuer URL must be a public HTTPS address"),
    );
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    expect(
      await screen.findByText("The issuer URL must be a public HTTPS address"),
    ).toBeInTheDocument();
    await user.click(screen.getByText("Add mapping"));
    expect(
      screen.queryByText("The issuer URL must be a public HTTPS address"),
    ).not.toBeInTheDocument();
    expect(screen.getByText(NOT_SAVED)).toBeInTheDocument();
  });

  it("keeps a failed enable's message when the save is blocked by validation", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    mockToggleSsoStatus.mockRejectedValue(rejected("Save the configuration first"));
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("switch", { name: "Enable OpenID Connect sign-in" }));
    expect(await screen.findByText("Save the configuration first")).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/Client ID/));
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    expect(await screen.findByText("Client ID is required")).toBeInTheDocument();
    expect(screen.getByText("Save the configuration first")).toBeInTheDocument();
    expect(mockUpdateSsoConfig).not.toHaveBeenCalled();
  });

  it("keeps the not-saved notice when a later save is blocked by validation", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    mockUpdateSsoConfig.mockRejectedValue(
      rejected("The issuer URL must be a public HTTPS address"),
    );
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    await screen.findByText("The issuer URL must be a public HTTPS address");
    await user.click(screen.getByText("Add mapping"));
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    expect(await screen.findByText("Every mapping needs a group name")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Remove mapping" })[1]);
    expect(screen.queryByText("Every mapping needs a group name")).not.toBeInTheDocument();
    expect(screen.getByText(NOT_SAVED)).toBeInTheDocument();
    expect(mockUpdateSsoConfig).toHaveBeenCalledTimes(1);
  });

  it("disables the enable switch while a save is in flight", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    let succeed: (value: unknown) => void = () => {};
    mockUpdateSsoConfig.mockImplementation(() => new Promise((resolve) => (succeed = resolve)));
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    const toggle = screen.getByRole("switch", { name: "Enable OpenID Connect sign-in" });
    await waitFor(() => expect(toggle).toBeDisabled());
    await act(async () => succeed({}));
    expect(toggle).toBeEnabled();
  });

  it("keeps a secret typed while the save was in flight", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    let succeed: (value: unknown) => void = () => {};
    mockUpdateSsoConfig.mockImplementation(() => new Promise((resolve) => (succeed = resolve)));
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    await waitFor(() => expect(mockUpdateSsoConfig).toHaveBeenCalled());
    const secret = screen.getByPlaceholderText("Saved. Leave blank to keep it.");
    await user.type(secret, "rotated");
    await act(async () => succeed({}));
    expect(secret).toHaveValue("rotated");
  });

  it("clears the mapping error when the empty mapping is filled in or removed", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByText("Add mapping"));
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    expect(await screen.findByText("Every mapping needs a group name")).toBeInTheDocument();

    await user.type(screen.getAllByLabelText("Group name")[1], "vw-editors");
    expect(screen.queryByText("Every mapping needs a group name")).not.toBeInTheDocument();

    await user.clear(screen.getAllByLabelText("Group name")[1]);
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    expect(await screen.findByText("Every mapping needs a group name")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Remove mapping" })[1]);
    expect(screen.queryByText("Every mapping needs a group name")).not.toBeInTheDocument();
  });

  it("saves without a global toast, since the form shows the error itself", async () => {
    const user = userEvent.setup();
    mockGetSsoConfig.mockResolvedValue(savedConfig);
    renderWithProviders(<OidcConfigSection />);
    await screen.findByDisplayValue("0oa123");
    await user.click(screen.getByRole("button", { name: "Save configuration" }));
    await waitFor(() => expect(mockUpdateSsoConfig).toHaveBeenCalled());
    expect(mockUpdateSsoConfig.mock.calls[0][1]).toEqual({ suppressGlobalErrorToast: true });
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
